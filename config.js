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
    endpoint: env("B2_S3_ENDPOINT"),
    region: env("B2_REGION"),
    accessKeyId: env("B2_ACCESS_KEY_ID"),
    secretAccessKey: env("B2_SECRET_ACCESS_KEY"),
    bucket: env("B2_BUCKET"),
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

module.exports = { config, env, envNumber };

