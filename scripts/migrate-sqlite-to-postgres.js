/*
 * One-time import of data/tong.db (or TONG_DATA_DIR/tong.db) into DATABASE_URL.
 * Run only against an empty/new PostgreSQL database:
 *   node scripts/migrate-sqlite-to-postgres.js
 */
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const sourcePath = path.join(process.env.TONG_DATA_DIR || path.join(__dirname, "..", "data"), "tong.db");
const tables = ["users","settings","suppliers","stock_items","requests","request_items","purchase_requests","purchase_items","payments","deliveries","delivery_items","inventory_ledger","batches","service_logs","bookings","custody_receipts","reversals","reversible_entries","alerts","audit_log","saved_submissions"];
const quote = (name) => `"${name.replaceAll('"', '""')}"`;

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  if (!fs.existsSync(sourcePath)) throw new Error(`SQLite source database not found: ${sourcePath}`);
  const sqlite = new DatabaseSync(sourcePath, { readOnly: true });
  process.env.TONG_SKIP_SEED = "1";
  const { pool } = require('../src/db'); const { ready } = require('../src/database/migrate');
  let client;
  try {
    await ready;
    client = await pool.connect();
    await client.query("BEGIN");
    await client.query(`LOCK TABLE ${tables.map(quote).join(",")} IN ACCESS EXCLUSIVE MODE`);
    for (const table of tables) {
      const { rows } = await client.query(`SELECT 1 FROM ${quote(table)} LIMIT 1`);
      if (rows.length) throw new Error(`Target database is not empty (${table}). Use a new database to avoid losing or skipping existing records.`);
    }
    for (const table of tables) {
      const columns = sqlite.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
      if (!columns.length) throw new Error(`SQLite source is missing required table: ${table}`);
      const rows = sqlite.prepare(`SELECT ${columns.map(quote).join(",")} FROM ${quote(table)}`).all();
      if (!rows.length) continue;
      const sql = `INSERT INTO ${quote(table)} (${columns.map(quote).join(",")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(",")})`;
      for (const row of rows) await client.query(sql, columns.map((column) => row[column]));
      if (columns.includes("id")) {
        const sequence = (await client.query("SELECT pg_get_serial_sequence($1, 'id') AS name", [table])).rows[0].name;
        if (sequence) await client.query(`SELECT setval($1, COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM ${quote(table)}`, [sequence]);
      }
      const count = (await client.query(`SELECT COUNT(*) AS count FROM ${quote(table)}`)).rows[0].count;
      if (count !== rows.length) throw new Error(`Row count verification failed for ${table}`);
      console.log(`Verified ${rows.length} ${table} row(s).`);
    }
    await client.query("COMMIT");
  } catch (error) {
    if (client) await client.query("ROLLBACK");
    throw error;
  } finally {
    if (client) client.release();
    sqlite.close();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(`SQLite migration failed: ${error.message}`);
  process.exitCode = 1;
});
