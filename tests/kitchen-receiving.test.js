const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.TONG_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tong-kitchen-'));
let server, db, cleanup, base, today, accepted;
async function call(url, user, body, key) {
  const response = await fetch(base + url, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-user-id': user, ...(key ? { 'idempotency-key': key } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, body: await response.json() };
}
const delivery = () => ({supplierName:'Kitchen supplier',items:[{stockItemId:5,kilos:1}]});
test.before(async () => {
  cleanup = await require('./helpers/postgres').createTestDatabase();
  ({db} = require('../src/db')); await require('../src/db').ready;
  ({server} = require('../src/server')); await new Promise(resolve => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  today = (await db.prepare("SELECT (statement_timestamp() AT TIME ZONE 'Asia/Manila')::date AS date").get()).date;
});
test.after(async () => {
  if(server) await new Promise(resolve=>server.close(resolve));
  if(db) await db.close(); if(cleanup) await cleanup();
  fs.rmSync(process.env.TONG_DATA_DIR,{recursive:true,force:true});
});
test('Kitchen receives deliveries with safe retries; Accountant and Waiter cannot receive', async () => {
  const before = (await db.prepare('SELECT on_hand FROM stock_items WHERE id=5').get()).on_hand;
  for(const role of ['accountant-1','waiter-1']) assert.equal((await call('/api/deliveries',role,delivery())).status,403);
  accepted = await call('/api/deliveries','kitchen-1',delivery(),'kitchen-receipt');
  assert.equal(accepted.status,201);
  assert.equal((await call('/api/deliveries','kitchen-1',delivery(),'kitchen-receipt')).body.receipt.id,accepted.body.receipt.id);
  assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id=5').get()).on_hand,before+1);
  assert.equal((await call('/api/deliveries','manager-1',delivery())).status,201);
  assert.equal((await call('/api/deliveries','owner-1',delivery())).status,201);
});
test('Kitchen EOD shows active original deliveries once, omitting corrections and reversals', async () => {
  const correction = await call(`/api/custody/${accepted.body.receipt.id}/correct`,'owner-1',{condition:'Delivery note'});
  assert.equal(correction.status,201);
  const reversed = await call('/api/deliveries','kitchen-1',delivery());
  assert.equal((await call(`/api/custody/${reversed.body.receipt.id}/undo`,'kitchen-1',{})).status,200);
  const result = await call(`/api/eod?date=${today}&service=ALL`,'kitchen-1');
  assert.equal(result.status,200);
  assert.equal(result.body.deliveries.filter(row=>row.source_reference===accepted.body.delivery.reference).length,1);
  assert.ok(!result.body.deliveries.some(row=>row.source_reference===reversed.body.delivery.reference));
  const accountant = await call(`/api/eod?date=${today}&service=ALL`,'accountant-1');
  assert.equal(accountant.body.deliveries,undefined);
  const submitted = await call('/api/eod','kitchen-1',{date:today,service:'ALL',payload:{spoiledFood:'',wasteNotes:''}});
  assert.equal(submitted.status,201);
  assert.deepEqual(submitted.body.report.payload.deliveries,result.body.deliveries);
});
