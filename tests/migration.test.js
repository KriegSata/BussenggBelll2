const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { Pool } = require('pg');
const { createTestDatabase } = require('./helpers/postgres');

test('SQLite import preserves edited data, text IDs, references and sequences; refuses reruns', async () => {
  const cleanup = await createTestDatabase();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tong-migrate-'));
  const sqlite = new DatabaseSync(path.join(dir, 'tong.db'));
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const source = fs.readFileSync(path.join(__dirname, '../src/database/schema.sql'), 'utf8');
    const schema = source.replaceAll('DEFAULT now()', 'DEFAULT CURRENT_TIMESTAMP')
      .replaceAll('SERIAL PRIMARY KEY', 'INTEGER PRIMARY KEY AUTOINCREMENT')
      .replaceAll('TIMESTAMPTZ', 'TEXT').replaceAll('DOUBLE PRECISION', 'REAL').replaceAll('ADD COLUMN IF NOT EXISTS', 'ADD COLUMN').replaceAll('id::text', 'CAST(id AS TEXT)');
    sqlite.exec(schema.replaceAll("'{}'::jsonb", "'{}'"));
    sqlite.exec(`
      INSERT INTO users VALUES ('owner-1', 'Actual Owner', 'OWNER', 'Station');
      INSERT INTO settings VALUES ('purchase_limit', '9876');
      INSERT INTO stock_items (id, name, category, on_hand) VALUES (1, 'Shrimp', 'Seafood', 123.5), (42, 'Custom Food', 'Other', 7);
      INSERT INTO requests (id, reference, service, requested_by, created_at) VALUES (21, 'LEGACY-21', 'LUNCH', 'owner-1', '2026-01-01T00:00:00.000Z');
      INSERT INTO request_items (request_id, stock_item_id, kilos) VALUES (21, 42, 2.5);
    `);
    const run = () => execFileSync(process.execPath, ['scripts/migrate-sqlite-to-postgres.js'], {
      cwd: path.join(__dirname, '..'), env: { ...process.env, TONG_DATA_DIR: dir }, encoding: 'utf8', timeout: 15000
    });
    assert.match(run(), /Verified 2 stock_items/);
    assert.equal((await pool.query('SELECT on_hand FROM stock_items WHERE id = 1')).rows[0].on_hand, 123.5);
    assert.equal((await pool.query('SELECT value FROM settings')).rows[0].value, '9876');
    assert.equal((await pool.query('SELECT name FROM users')).rows[0].name, 'Actual Owner');
    assert.equal((await pool.query('SELECT stock_item_id FROM request_items')).rows[0].stock_item_id, 42);
    assert.equal((await pool.query("INSERT INTO stock_items (name,category) VALUES ('Next','Other') RETURNING id")).rows[0].id, 43);
    assert.throws(run, /Target database is not empty/);
    assert.equal((await pool.query('SELECT COUNT(*)::integer AS count FROM stock_items')).rows[0].count, 3);
  } finally {
    sqlite.close();
    await pool.end();
    await cleanup();
    assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
