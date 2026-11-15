const test = require('node:test');
const assert = require('node:assert/strict');
const { createTestDatabase } = require('./helpers/postgres');

test('snapshot startup installs supply catalogs and handoff schema without demo users or opening quantities', async () => {
  const cleanup = await createTestDatabase();
  process.env.TONG_SKIP_SEED = '1';
  process.env.TONG_DEMO = '0';
  let db;
  try {
    const connection = require('../src/db');
    db = connection.db;
    await connection.ready;
    const migration = require('../src/database/migrate');
    await migration.initialize();
    assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM users').get()).count, 0);
    assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM purchase_requests').get()).count, 0);
    const supplies = await db.prepare('SELECT * FROM kitchen_supply_items').all();
    assert.ok(supplies.length > 0);
    assert.ok(supplies.every(item => Number(item.storeroom_on_hand) === 0 && Number(item.kitchen_on_hand) === 0));
    assert.equal(new Set(supplies.map(item => item.name.toLowerCase())).size, supplies.length);
    assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM kitchen_handoff_reconciliations').get()).count, 0);
  } finally {
    if (db) await db.close();
    await cleanup();
  }
});
