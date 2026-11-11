const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createTestDatabase } = require('./helpers/postgres');
const { configuration, capture, prepare, createQueue, toolFailure } = require('../scripts/snapshot');

test('snapshot diagnostics explain authentication failures without exposing credentials', () => {
  const env = { DATABASE_URL: 'postgresql://postgres:secret%40value@localhost/tong', PGPASSWORD: 'secret@value' };
  const message = toolFailure('pg_dump', { stderr: `password authentication failed: ${env.DATABASE_URL} secret@value secret%40value` }, env);
  assert.match(message, /Re-enter the PostgreSQL password/);
  assert.ok(!message.includes('secret'));
  assert.match(toolFailure('pg_dump', { code: 'ENOENT' }, env), /PG_BIN/);
});

test('snapshot queue groups inputs and reruns once after changes during an export', async () => {
  let calls = 0, release;
  const queue = createQueue(async () => { calls++; if (calls === 1) await new Promise(resolve => { release = resolve; }); }, { delay: 10000 });
  queue.schedule(); queue.schedule();
  const done = queue.flush();
  await Promise.resolve();
  queue.schedule(); queue.schedule(); release();
  await done;
  assert.equal(calls, 2);
});
test('failed export can be retried on the next change', async () => {
  let calls = 0, errors = 0;
  const queue = createQueue(async () => { if (++calls === 1) throw new Error('offline'); }, { delay: 10000, onError: () => errors++ });
  queue.schedule(); await queue.flush(); queue.schedule(); await queue.flush();
  assert.equal(calls, 2); assert.equal(errors, 1);
});
test('production disables source configuration and missing replica snapshot fails clearly', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tong-snapshot-mode-'));
  try {
    fs.writeFileSync(path.join(base, '.snapshot-local.json'), '{"mode":"source"}');
    assert.equal(configuration(base, { NODE_ENV: 'production', TONG_SNAPSHOT_MODE: 'source' }).mode, 'off');
    await assert.rejects(prepare(configuration(base, { TONG_SNAPSHOT_MODE: 'replica' })), /snapshot is missing/);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});
test('shared snapshot replaces local data once, local export stays separate, and failed SQL rolls back', async () => {
  const cleanup = await createTestDatabase();
  const { Pool } = require('pg');
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tong-snapshot-db-'));
  const source = configuration(base, { ...process.env, TONG_SNAPSHOT_MODE: 'source' });
  const replica = { ...source, mode: 'replica' };
  try {
    await db.query('CREATE TABLE snapshot_rows (id SERIAL PRIMARY KEY, name TEXT NOT NULL); INSERT INTO snapshot_rows(name) VALUES (\'canonical\')');
    await capture(source);
    const original = fs.readFileSync(source.shared, 'utf8');
    assert.match(original, /canonical/);
    // Simulate a different machine by removing only this temporary fixture's local marker.
    for (const file of fs.readdirSync(source.runtime)) fs.unlinkSync(path.join(source.runtime, file));
    await db.query("UPDATE snapshot_rows SET name='local'; CREATE TABLE local_only (id int)");
    assert.equal(await prepare(replica), true);
    assert.equal((await db.query('SELECT name FROM snapshot_rows')).rows[0].name, 'canonical');
    assert.equal((await db.query("SELECT to_regclass('local_only') AS name")).rows[0].name, null);
    await db.query("UPDATE snapshot_rows SET name='local edit'");
    assert.equal(await prepare(replica), false);
    assert.equal((await db.query('SELECT name FROM snapshot_rows')).rows[0].name, 'local edit');
    await capture(replica);
    assert.equal(fs.readFileSync(source.shared, 'utf8'), original);
    assert.match(fs.readFileSync(replica.local, 'utf8'), /local edit/);
    fs.writeFileSync(source.shared, 'THIS IS INVALID SQL;');
    await assert.rejects(prepare(replica), /psql failed/);
    assert.equal((await db.query('SELECT name FROM snapshot_rows')).rows[0].name, 'local edit');
    fs.writeFileSync(source.shared, original);
    assert.equal(await prepare(replica), false);
    await db.query("INSERT INTO snapshot_rows(name) VALUES ('sequence check')");
    assert.equal((await db.query('SELECT MAX(id) AS id FROM snapshot_rows')).rows[0].id, 2);
  } finally {
    await db.end(); await cleanup();
    fs.rmSync(base, { recursive: true, force: true });
  }
});
