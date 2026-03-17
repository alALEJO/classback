const { Pool } = require("pg");
const { config } = require("./config");

if (!config.databaseUrl) {
  throw new Error("Missing DATABASE_URL. Set it in .env or Railway variables.");
}

const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: config.pgSsl,
});

async function run(sql, ...params) {
  await pool.query(sql, params);
}

async function get(sql, ...params) {
  const r = await pool.query(sql, params);
  return r.rows[0] || undefined;
}

async function all(sql, ...params) {
  const r = await pool.query(sql, params);
  return r.rows;
}

async function initSchema() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS classes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS chats (
        id TEXT PRIMARY KEY,
        class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        created_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS images (
        id TEXT PRIMARY KEY,
        chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
        storage_name TEXT,
        b2_bucket TEXT,
        b2_key TEXT,
        original_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes BIGINT NOT NULL,
        created_at BIGINT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_chats_class_id ON chats(class_id);
      CREATE INDEX IF NOT EXISTS idx_images_chat_id ON images(chat_id);
    `);
  } finally {
    client.release();
  }
}

module.exports = { pool, run, get, all, initSchema };

