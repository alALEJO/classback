const path = require("path");
const fs = require("fs");
const express = require("express");
const helmet = require("helmet");
const multer = require("multer");
const bcrypt = require("bcryptjs");
const { nanoid } = require("nanoid");
const { config } = require("./config");
const { run, get, all, initSchema } = require("./db");
const { B2_ENABLED, putImage, signedGetUrl } = require("./storage/b2");

const PORT = config.port;
const UPLOAD_DIR = path.isAbsolute(config.uploadDir) ? config.uploadDir : path.join(__dirname, config.uploadDir);

if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const app = express();
// CSP por defecto solo permite img desde 'self'. Las URLs firmadas de B2 usan el host del S3 endpoint
// (ej. s3.us-east-005.backblazeb2.com), que NO coincide con *.backblazeb2.com (un solo nivel).
const b2ImgHost =
  config.b2.enabled && config.b2.endpoint
    ? (() => {
        try {
          return new URL(config.b2.endpoint).host;
        } catch {
          return null;
        }
      })()
    : null;
const imgSrcDirectives = ["'self'", "data:", "blob:"];
if (b2ImgHost) imgSrcDirectives.push(`https://${b2ImgHost}`);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        "img-src": imgSrcDirectives,
      },
    },
  })
);
app.use(express.json({ limit: "2mb" }));

app.use(express.static(path.join(__dirname, "public")));

/** @type {Map<string, { classId: string, createdAt: number }>} */
const sessions = new Map();

/** pg devuelve BIGINT como string; JSON necesita número para fechas en el cliente */
function asNumber(v) {
  if (v == null) return v;
  if (typeof v === "bigint") return Number(v);
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function getToken(req) {
  const auth = req.headers.authorization || "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  if (typeof req.query.token === "string" && req.query.token.trim()) return req.query.token.trim();
  return null;
}

function requireAuth(req, res, next) {
  const token = getToken(req);
  if (!token) return res.status(401).json({ error: "missing_token" });
  const session = sessions.get(token);
  if (!session) return res.status(401).json({ error: "invalid_token" });
  req.session = session;
  req.token = token;
  return next();
}

const upload = multer({
  storage: B2_ENABLED
    ? multer.memoryStorage()
    : multer.diskStorage({
        destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
        filename: (_req, file, cb) => {
          const ext = path.extname(file.originalname || "").slice(0, 12);
          cb(null, `${nanoid(16)}${ext}`);
        },
      }),
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype || !file.mimetype.toLowerCase().startsWith("image/")) {
      return cb(new Error("only_images_allowed"));
    }
    cb(null, true);
  },
});

app.post("/api/classes", async (req, res) => {
  const name = (req.body?.name || "").trim();
  const password = String(req.body?.password || "");
  if (!name) return res.status(400).json({ error: "missing_name" });
  if (password.length < 4) return res.status(400).json({ error: "weak_password", minLength: 4 });

  const id = nanoid(10);
  const password_hash = await bcrypt.hash(password, 10);
  const created_at = Date.now();

  await run("INSERT INTO classes (id, name, password_hash, created_at) VALUES ($1, $2, $3, $4)", id, name, password_hash, created_at);

  return res.json({ classId: id, name });
});

app.post("/api/login", async (req, res) => {
  const classId = String(req.body?.classId || "").trim();
  const password = String(req.body?.password || "");
  if (!classId) return res.status(400).json({ error: "missing_classId" });
  if (!password) return res.status(400).json({ error: "missing_password" });

  const row = await get("SELECT id, name, password_hash FROM classes WHERE id = $1", classId);
  if (!row) return res.status(404).json({ error: "class_not_found" });
  const ok = await bcrypt.compare(password, row.password_hash);
  if (!ok) return res.status(401).json({ error: "invalid_credentials" });

  const token = nanoid(32);
  sessions.set(token, { classId: row.id, createdAt: Date.now() });
  return res.json({ token, class: { id: row.id, name: row.name } });
});

app.get("/api/me", requireAuth, async (req, res) => {
  const c = await get("SELECT id, name, created_at FROM classes WHERE id = $1", req.session.classId);
  if (!c) return res.status(401).json({ error: "invalid_token" });
  return res.json({ token: req.token, class: { ...c, created_at: asNumber(c.created_at) } });
});

app.get("/api/chats", requireAuth, async (req, res) => {
  const chats = await all("SELECT id, title, created_at FROM chats WHERE class_id = $1 ORDER BY created_at DESC", req.session.classId);
  return res.json({
    chats: chats.map((ch) => ({ ...ch, created_at: asNumber(ch.created_at) })),
  });
});

app.post("/api/chats", requireAuth, async (req, res) => {
  const title = (req.body?.title || "").trim();
  if (!title) return res.status(400).json({ error: "missing_title" });

  const id = nanoid(10);
  const created_at = Date.now();
  await run("INSERT INTO chats (id, class_id, title, created_at) VALUES ($1, $2, $3, $4)", id, req.session.classId, title, created_at);
  return res.json({ chat: { id, title, created_at } });
});

async function ensureChatBelongsToClass(chatId, classId) {
  const chat = await get("SELECT id, class_id, title FROM chats WHERE id = $1", chatId);
  if (!chat) return { ok: false, status: 404, error: "chat_not_found" };
  if (chat.class_id !== classId) return { ok: false, status: 403, error: "forbidden" };
  return { ok: true, chat };
}

app.get("/api/chats/:chatId/images", requireAuth, async (req, res) => {
  const chatId = String(req.params.chatId || "").trim();
  const access = await ensureChatBelongsToClass(chatId, req.session.classId);
  if (!access.ok) return res.status(access.status).json({ error: access.error });

  const images = await all(
    "SELECT id, storage_name, b2_bucket, b2_key, original_name, mime_type, size_bytes, created_at FROM images WHERE chat_id = $1 ORDER BY created_at DESC",
    chatId
  );

  const mapped = [];
  for (const img of images) {
    const base = {
      ...img,
      size_bytes: asNumber(img.size_bytes),
      created_at: asNumber(img.created_at),
    };
    if (img.b2_key && B2_ENABLED) {
      const url = await signedGetUrl({
        bucket: img.b2_bucket,
        key: img.b2_key,
        mimeType: img.mime_type,
        originalName: img.original_name,
      });
      mapped.push({ ...base, url, storage: "b2" });
    } else {
      mapped.push({ ...base, url: `/files/${img.id}?token=${encodeURIComponent(req.token)}`, storage: "local" });
    }
  }
  return res.json({
    chat: { id: access.chat.id, title: access.chat.title },
    images: mapped,
  });
});

app.post(
  "/api/chats/:chatId/images",
  requireAuth,
  (req, res, next) => upload.single("image")(req, res, next),
  async (req, res) => {
    const chatId = String(req.params.chatId || "").trim();
    const access = await ensureChatBelongsToClass(chatId, req.session.classId);
    if (!access.ok) {
      if (req.file?.path) fs.promises.unlink(req.file.path).catch(() => {});
      return res.status(access.status).json({ error: access.error });
    }

    if (!req.file) return res.status(400).json({ error: "missing_file" });

    const id = nanoid(12);
    const now = Date.now();

    let storage_name = null;
    let b2_key = null;
    let b2_bucket = null;

    if (B2_ENABLED) {
      const ext = path.extname(req.file.originalname || "").slice(0, 12);
      b2_key = `${chatId}/${id}${ext}`;
      const uploaded = await putImage({
        key: b2_key,
        body: req.file.buffer,
        contentType: req.file.mimetype,
      });
      b2_bucket = uploaded.bucket;
    } else {
      storage_name = req.file.filename;
    }

    await run(
      `INSERT INTO images (id, chat_id, storage_name, b2_bucket, b2_key, original_name, mime_type, size_bytes, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      id,
      chatId,
      storage_name,
      b2_bucket,
      b2_key,
      req.file.originalname,
      req.file.mimetype,
      req.file.size,
      now
    );

    return res.json({
      image: {
        id,
        original_name: req.file.originalname,
        mime_type: req.file.mimetype,
        size_bytes: req.file.size,
        created_at: now,
        url: B2_ENABLED
          ? await signedGetUrl({
              bucket: b2_bucket,
              key: b2_key,
              mimeType: req.file.mimetype,
              originalName: req.file.originalname,
            })
          : `/files/${id}?token=${encodeURIComponent(req.token)}`,
      },
    });
  }
);

app.get("/files/:imageId", async (req, res) => {
  if (B2_ENABLED) return res.status(404).send("not_found");
  const token = getToken(req);
  if (!token) return res.status(401).send("missing_token");
  const session = sessions.get(token);
  if (!session) return res.status(401).send("invalid_token");

  const imageId = String(req.params.imageId || "").trim();
  const row = await get(
    `SELECT images.id, images.storage_name, images.original_name, images.mime_type, chats.class_id
     FROM images
     JOIN chats ON chats.id = images.chat_id
     WHERE images.id = $1`,
    imageId
  );
  if (!row) return res.status(404).send("not_found");
  if (row.class_id !== session.classId) return res.status(403).send("forbidden");

  const filePath = path.join(UPLOAD_DIR, row.storage_name);
  res.setHeader("Content-Type", row.mime_type);
  res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(row.original_name)}"`);
  return res.sendFile(filePath);
});

app.use((err, _req, res, _next) => {
  if (String(err?.message || "") === "only_images_allowed") {
    return res.status(400).json({ error: "only_images_allowed" });
  }
  if (err?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "file_too_large", maxBytes: 10 * 1024 * 1024 });
  }
  console.error(err);
  return res.status(500).json({ error: "server_error" });
});

initSchema()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  })
  .catch((e) => {
    console.error("Failed to start:", e);
    process.exit(1);
  });

