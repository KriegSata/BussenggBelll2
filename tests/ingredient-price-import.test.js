const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { applyPrices, priceList } = require('../prices/import-prices');
let cleanup, client, db;
test.before(async () => {
  cleanup = await require('./helpers/postgres').createTestDatabase();
  ({db} = require('../src/db')); await require('../src/db').ready;
  client = new Client({connectionString:process.env.DATABASE_URL}); await client.connect();
});
test.after(async () => { if(client) await client.end(); if(db) await db.close(); if(cleanup) await cleanup(); });
test('imports all 44 source prices without changing existing quantities or producing duplicate history on rerun', async () => {
  const before = (await client.query("SELECT on_hand,reserved,freezer,unit FROM stock_items WHERE name='Shrimp'")).rows[0];
  const result = await applyPrices(client);
  assert.equal(result.created.length,43);
  assert.deepEqual((await client.query("SELECT on_hand,reserved,freezer,unit FROM stock_items WHERE name='Shrimp'")).rows[0],before);
  for(const row of priceList()) {
    const item = (await client.query('SELECT * FROM stock_items WHERE name=$1',[row.name])).rows[0];
    assert.equal(item.usual_price,row.price); assert.equal(item.current_price,row.price);
    if(row.name!=='Shrimp') assert.equal(item.on_hand,0);
  }
  const history = (await client.query('SELECT COUNT(*)::int AS count FROM item_price_history')).rows[0].count;
  assert.equal((await applyPrices(client)).unchanged.length,44);
  assert.equal((await client.query('SELECT COUNT(*)::int AS count FROM item_price_history')).rows[0].count,history);
});
test('a conflicting unit rolls back every price and history write', async () => {
  await client.query("UPDATE stock_items SET usual_price=1,current_price=1 WHERE name='Shrimp'");
  await client.query("UPDATE stock_items SET unit='box' WHERE name='Uling'");
  const history = (await client.query('SELECT COUNT(*)::int AS count FROM item_price_history')).rows[0].count;
  await assert.rejects(()=>applyPrices(client),/unit differs/);
  assert.equal((await client.query("SELECT usual_price FROM stock_items WHERE name='Shrimp'")).rows[0].usual_price,1);
  assert.equal((await client.query('SELECT COUNT(*)::int AS count FROM item_price_history')).rows[0].count,history);
});
