const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createTestDatabase } = require('./helpers/postgres');
let db, server, cleanup, base;
before(async () => {
  cleanup = await createTestDatabase();
  const database = require('../src/db'); db = database.db; await require('../src/database/migrate').ready;
  server = require('../src/server').server;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); if (db) await db.close(); if (cleanup) await cleanup(); });
const request = (url, role = 'owner-1') => fetch(base + url, { headers: { 'x-user-id': role } });
const dates = 'period=custom&start=2025-02-10&end=2025-02-10';

test('stock export returns all selected balances and only movements in inclusive Manila dates', async () => {
  const item = await db.prepare("INSERT INTO stock_items (name,category,on_hand,usual_price) VALUES ('Export test ingredient','raw food',12,25)").run();
  for (const [date, ref] of [['2025-02-09T15:59:59Z', 'BEFORE'], ['2025-02-09T16:00:00Z', 'START'], ['2025-02-10T15:59:59Z', 'END'], ['2025-02-10T16:00:00Z', 'AFTER']]) {
    await db.prepare("INSERT INTO inventory_ledger (stock_item_id,action,kilos,reference,actor_id,created_at) VALUES (?,'MANUAL_ADJUSTMENT',1,?,'owner-1',?)").run(item.lastInsertRowid, ref, date);
  }
  const response = await request('/api/exports/stock?' + dates + '&sections=raw');
  assert.equal(response.status, 200);
  const { sections } = await response.json();
  assert.equal(sections.length, 2);
  const balance = sections[0].rows.find(row => row[0] === 'Export test ingredient');
  assert.equal(balance[2], 12); assert.equal(balance[5], 25); assert.equal(balance[6], "Available");
  assert.ok(!sections[0].headers.includes("Stock value (PHP)"));
  assert.deepEqual(sections[1].rows.filter(row => row[1] === 'Export test ingredient').map(row => row[5]), ['START', 'END']);
  assert.equal((await request('/api/exports/stock?' + dates + '&sections=bad')).status, 400);
  assert.equal((await request('/api/exports/stock?' + dates + '&sections=raw', 'marketing-1')).status, 403);
});

test('takeout balances and movements obey category selection and role visibility', async () => {
  const item = await db.prepare("INSERT INTO takeout_items (name,kind,unit,on_hand,unit_price,visible,created_at,updated_at) VALUES ('Export hidden bilao','Bilao','bilao',3,100,0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)").run();
  await db.prepare("INSERT INTO takeout_movements (takeout_item_id,action,quantity,unit,actor_id,created_at) VALUES (?,'ADJUSTMENT',3,'bilao','owner-1','2025-02-10T04:00:00Z')").run(item.lastInsertRowid);
  const path = '/api/exports/stock?' + dates + '&sections=takeout';
  const owner = await (await request(path)).json();
  assert.equal(owner.sections.length, 2);
  assert.ok(owner.sections[0].rows.some(row => row[0] === 'Export hidden bilao'));
  const marketingResponse = await request(path, 'marketing-1');
  assert.equal(marketingResponse.status, 200);
  const marketing = await marketingResponse.json();
  assert.ok(!marketing.sections.flatMap(section => section.rows).some(row => row.includes('Export hidden bilao')));
});

test('dated activity export includes more than 200 matching receipts and excludes other dates', async () => {
  await db.prepare(`INSERT INTO custody_receipts (receipt_number,source_type,source_reference,action,actor_id,actor_role,station,device_id,created_at)
    SELECT 'EXPORT-' || n,'BATCH','B-' || n,'COOK','kitchen-1','KITCHEN','KITCHEN','test','2025-02-10T04:00:00Z' FROM generate_series(1,205) n`).run();
  const response = await request('/api/custody?' + dates);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).receipts.length, 205);
  assert.equal((await (await request('/api/custody?period=custom&start=2025-02-11&end=2025-02-11')).json()).receipts.length, 0);
});

test('report data exports keep explicit headers for empty ranges and reject invalid dates', async () => {
  const response = await request('/api/reports/export?' + dates + '&type=payments&format=json');
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.ok(data.columns.includes('amount'));
  assert.deepEqual(data.rows, []);
  assert.equal((await request('/api/exports/stock?period=custom&start=2025-02-30&end=2025-03-01&sections=raw')).status, 400);
  assert.equal((await request('/api/reports/export?' + dates + '&type=payments&format=json', 'waiter-1')).status, 403);
});
