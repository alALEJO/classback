const path = require("path");
const fs = require("fs");
const express = require("express");
const helmet = require("helmet");
const multer = require("multer");
const bcrypt = require("bcryptjs");
const { nanoid } = require("nanoid");
const sqlite3 = require("sqlite3");
const { open } = require("sqlite");

const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "data.sqlite");
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, "uploads");

if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const app = express();
app.use(helmet());
app.use(express.json({ limit: "2mb" }));

app.use(express.static(path.join(__dirname, "public")));

/** @type {Map<string, { classId: string, createdAt: number }>} */
const sessions = new Map();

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

async function initDb() {
  const db = await open({ filename: DB_PATH, driver: sqlite3.Database });
  await db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS classes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chats (
      id TEXT PRIMARY KEY,
      class_id TEXT NOT NULL,
      title TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS images (
      id TEXT PRIMARY KEY,
      chat_id TEXT NOT NULL,
      storage_name TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_chats_class_id ON chats(class_id);
    CREATE INDEX IF NOT EXISTS idx_images_chat_id ON images(chat_id);
  `);
  return db;
}

const upload = multer({
  storage: multer.diskStorage({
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

let db;

app.post("/api/classes", async (req, res) => {
  const name = (req.body?.name || "").trim();
  const password = String(req.body?.password || "");
  if (!name) return res.status(400).json({ error: "missing_name" });
  if (password.length < 4) return res.status(400).json({ error: "weak_password", minLength: 4 });

  const id = nanoid(10);
  const password_hash = await bcrypt.hash(password, 10);
  const created_at = Date.now();

  await db.run(
    "INSERT INTO classes (id, name, password_hash, created_at) VALUES (?, ?, ?, ?)",
    id,
    name,
    password_hash,
    created_at
  );

  return res.json({ classId: id, name });
});

app.post("/api/login", async (req, res) => {
  const classId = String(req.body?.classId || "").trim();
  const password = String(req.body?.password || "");
  if (!classId) return res.status(400).json({ error: "missing_classId" });
  if (!password) return res.status(400).json({ error: "missing_password" });

  const row = await db.get("SELECT id, name, password_hash FROM classes WHERE id = ?", classId);
  if (!row) return res.status(404).json({ error: "class_not_found" });
  const ok = await bcrypt.compare(password, row.password_hash);
  if (!ok) return res.status(401).json({ error: "invalid_credentials" });

  const token = nanoid(32);
  sessions.set(token, { classId: row.id, createdAt: Date.now() });
  return res.json({ token, class: { id: row.id, name: row.name } });
});

app.get("/api/me", requireAuth, async (req, res) => {
  const c = await db.get("SELECT id, name, created_at FROM classes WHERE id = ?", req.session.classId);
  if (!c) return res.status(401).json({ error: "invalid_token" });
  return res.json({ token: req.token, class: c });
});

app.get("/api/chats", requireAuth, async (req, res) => {
  const chats = await db.all(
    "SELECT id, title, created_at FROM chats WHERE class_id = ? ORDER BY created_at DESC",
    req.session.classId
  );
  return res.json({ chats });
});

app.post("/api/chats", requireAuth, async (req, res) => {
  const title = (req.body?.title || "").trim();
  if (!title) return res.status(400).json({ error: "missing_title" });

  const id = nanoid(10);
  const created_at = Date.now();
  await db.run(
    "INSERT INTO chats (id, class_id, title, created_at) VALUES (?, ?, ?, ?)",
    id,
    req.session.classId,
    title,
    created_at
  );
  return res.json({ chat: { id, title, created_at } });
});

async function ensureChatBelongsToClass(chatId, classId) {
  const chat = await db.get("SELECT id, class_id, title FROM chats WHERE id = ?", chatId);
  if (!chat) return { ok: false, status: 404, error: "chat_not_found" };
  if (chat.class_id !== classId) return { ok: false, status: 403, error: "forbidden" };
  return { ok: true, chat };
}

app.get("/api/chats/:chatId/images", requireAuth, async (req, res) => {
  const chatId = String(req.params.chatId || "").trim();
  const access = await ensureChatBelongsToClass(chatId, req.session.classId);
  if (!access.ok) return res.status(access.status).json({ error: access.error });

  const images = await db.all(
    "SELECT id, original_name, mime_type, size_bytes, created_at FROM images WHERE chat_id = ? ORDER BY created_at DESC",
    chatId
  );
  return res.json({
    chat: { id: access.chat.id, title: access.chat.title },
    images: images.map((img) => ({
      ...img,
      url: `/files/${img.id}?token=${encodeURIComponent(req.token)}`,
    })),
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
    await db.run(
      `INSERT INTO images (id, chat_id, storage_name, original_name, mime_type, size_bytes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      chatId,
      req.file.filename,
      req.file.originalname,
      req.file.mimetype,
      req.file.size,
      Date.now()
    );

    return res.json({
      image: {
        id,
        original_name: req.file.originalname,
        mime_type: req.file.mimetype,
        size_bytes: req.file.size,
        created_at: Date.now(),
        url: `/files/${id}?token=${encodeURIComponent(req.token)}`,
      },
    });
  }
);

app.get("/files/:imageId", async (req, res) => {
  const token = getToken(req);
  if (!token) return res.status(401).send("missing_token");
  const session = sessions.get(token);
  if (!session) return res.status(401).send("invalid_token");

  const imageId = String(req.params.imageId || "").trim();
  const row = await db.get(
    `SELECT images.id, images.storage_name, images.original_name, images.mime_type, chats.class_id
     FROM images
     JOIN chats ON chats.id = images.chat_id
     WHERE images.id = ?`,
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

initDb()
  .then((d) => {
    db = d;
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  })
  .catch((e) => {
    console.error("Failed to start:", e);
    process.exit(1);
  });

