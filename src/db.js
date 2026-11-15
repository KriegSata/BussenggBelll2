const { Pool, types } = require("pg");
const { AsyncLocalStorage } = require("node:async_hooks");
// Keep the API's existing numeric and ISO date representation.
types.setTypeParser(20, Number);
types.setTypeParser(1700, Number);
types.setTypeParser(1082, (value) => value);
types.setTypeParser(1184, (value) => new Date(value).toISOString());
const { applyPendingRestore } = require("../scripts/backup");
applyPendingRestore();

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required. Set it to a PostgreSQL connection string before starting Tong.");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.PGPOOL_MAX || 10),
  ssl: process.env.PGSSL === "disable" ? false : (process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : undefined)
});
const sessions = new AsyncLocalStorage();

function placeholders(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

async function query(text, params = []) {
  return (sessions.getStore() || pool).query(placeholders(text), params);
}

const db = {
  query,
  async withSession(write, callback) {
    const client = await pool.connect();
    try {
      // Preserve SQLite's serialized writes across stations and server processes.
      if (write) await client.query("SELECT pg_advisory_lock(85421001)");
      return await sessions.run(client, callback);
    } finally {
      let cleanupError;
      try {
        await client.query("ROLLBACK");
        if (write) await client.query("SELECT pg_advisory_unlock(85421001)");
      } catch (error) {
        cleanupError = error;
      } finally {
        client.release(cleanupError);
      }
      if (cleanupError) throw cleanupError;
    }
  },
  prepare(text) {
    return {
      async get(...params) { return (await query(text, params)).rows[0]; },
      async all(...params) { return (await query(text, params)).rows; },
      async run(...params) {
        const isInsert = /^\s*INSERT\s+INTO\s+/i.test(text);
        const statement = isInsert && !/\bRETURNING\b/i.test(text)
          ? `${text.replace(/;\s*$/, "")} RETURNING *`
          : text;
        const result = await query(statement, params);
        const row = isInsert ? (result.rows[0] || {}) : {};
        return { ...row, changes: result.rowCount, lastInsertRowid: row.id };
      }
    };
  },
  async exec(text) { return query(text); },
  async close() { await pool.end(); }
};

function now() { return new Date().toISOString(); }

module.exports = { db, now, pool, get ready() { return require("./database/migrate").ready; } };
