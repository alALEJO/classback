require("dotenv").config();

function env(name, { required = false, defaultValue } = {}) {
  const v = process.env[name];
  if (v == null || String(v).trim() === "") {
    if (required) throw new Error(`Missing env var: ${name}`);
    return defaultValue;
  }
  return String(v);
}


function envNumber(name, { required = false, defaultValue, min, max } = {}) {
  const raw = env(name, { required, defaultValue });
  if (raw == null) return raw;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`Invalid number env var: ${name}`);
  if (min != null && n < min) return min;
  if (max != null && n > max) return max;
  return n;
}

function toHttpsUrlOrEmpty(value, envName) {
  if (!value) return "";
  const trimmed = String(value).trim();
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(withProtocol);
  } catch {
    throw new Error(`Invalid URL env var: ${envName}`);
  }
  if (!/^https?:$/i.test(parsed.protocol)) {
    throw new Error(`Invalid protocol for env var: ${envName}`);
  }
  return parsed.toString().replace(/\/$/, "");
}

function redactConnectionString(value) {
  if (!value) return "";
  try {
    const u = new URL(value);
    if (u.password) u.password = "***";
    if (u.username) u.username = "***";
    return u.toString();
  } catch {
    return "***";
  }
}

const config = {
  port: envNumber("PORT", { defaultValue: 3000, min: 1, max: 65535 }),

  // Postgres
  databaseUrl: env("DATABASE_URL", { defaultValue: "" }),
  pgSsl:
    env("PGSSL", { defaultValue: "true" }).toLowerCase() === "false"
      ? false
      : { rejectUnauthorized: false },

  // Local uploads (fallback when B2 not configured)
  uploadDir: env("UPLOAD_DIR", { defaultValue: "uploads" }),

  // B2 (S3 compatible)
  b2: {
    endpoint: toHttpsUrlOrEmpty(env("B2_S3_ENDPOINT", { defaultValue: "" }), "B2_S3_ENDPOINT"),
    region: env("B2_REGION", { defaultValue: "" }),
    accessKeyId: env("B2_ACCESS_KEY_ID", { defaultValue: "" }),
    secretAccessKey: env("B2_SECRET_ACCESS_KEY", { defaultValue: "" }),
    bucket: env("B2_BUCKET", { defaultValue: "" }),
    signedUrlTtlSeconds: envNumber("B2_SIGNED_URL_TTL_SECONDS", {
      defaultValue: 600,
      min: 10,
      max: 3600,
    }),
  },
};

config.b2.enabled = Boolean(
  config.b2.endpoint &&
    config.b2.region &&
    config.b2.accessKeyId &&
    config.b2.secretAccessKey &&
    config.b2.bucket
);

function getSafeRuntimeConfig() {
  return {
    port: config.port,
    pgSsl: config.pgSsl !== false,
    databaseUrl: redactConnectionString(config.databaseUrl),
    uploadDir: config.uploadDir,
    b2: {
      enabled: config.b2.enabled,
      endpoint: config.b2.endpoint || "",
      region: config.b2.region || "",
      bucket: config.b2.bucket || "",
      accessKeyId: config.b2.accessKeyId ? `${config.b2.accessKeyId.slice(0, 4)}***` : "",
      secretAccessKey: config.b2.secretAccessKey ? "***" : "",
      signedUrlTtlSeconds: config.b2.signedUrlTtlSeconds,
    },
  };
}

module.exports = { config, env, envNumber, getSafeRuntimeConfig };

