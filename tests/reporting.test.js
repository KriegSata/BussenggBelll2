const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { reportRange } = require('../src/reporting');
const { createTestDatabase } = require('./helpers/postgres');
const range = (query, instant = '2026-11-09T16:00:00Z') => reportRange(new URL(`http://local/?${query}`), new Date(instant));

test('periods include today in Manila and compare the immediately preceding equal number of days', () => {
  assert.deepEqual(range('period=weekly'), { period: 'weekly', days: 7, start: '2026-11-04', end: '2026-11-10', previous: { start: '2026-10-28', end: '2026-11-03' } });
  assert.equal(range('period=monthly').days, 30);
  assert.equal(range('period=quarterly').days, 90);
  assert.deepEqual(range('period=custom&start=2024-02-28&end=2024-03-01').previous, { start: '2024-02-25', end: '2024-02-27' });
  for (const query of ['period=bad', 'period=custom', 'period=custom&start=2026-02-30&end=2026-03-01', 'period=custom&start=2026-12-01&end=2026-11-01', 'period=custom&start=garbage&end=2026-11-01']) assert.throws(() => range(query), /valid/);
});

let db, server, cleanup, base;
before(async () => {
  cleanup = await createTestDatabase();
  const database = require('../src/db'); db = database.db; await require('../src/database/migrate').ready;
  server = require('../src/server').server;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); if (db) await db.close(); if (cleanup) await cleanup(); });
const request = (path, role = 'owner-1') => fetch(base + path, { headers: { 'x-user-id': role } });
const custom = '?period=custom&start=2025-02-10&end=2025-02-11';
async function log(kind, kilos, date, decision = null) {
  return (await db.prepare('INSERT INTO service_logs (kind,stock_item_id,kilos,service,decision,actor_id,created_at) VALUES (?,1,?,\'LUNCH\',?,\'waiter-1\',?)').run(kind, kilos, decision, date)).lastInsertRowid;
}
test('summary counts only cooked service and served takeout kilos, handles Manila boundaries and excludes reversals', async () => {
  await log('DISPLAY', 2, '2025-02-09T16:00:00Z'); // Manila Feb 10, inclusive start
  await log('REFILL', 3, '2025-02-11T15:59:59Z'); // inclusive end
  await log('DISPLAY', 8, '2025-02-09T15:59:59Z'); // previous period
  await log('DISPLAY', 50, '2025-02-11T16:00:00Z'); // outside both periods
  await log('LEFTOVER', 4, '2025-02-10T04:00:00Z', 'DISCARD');
  await log('LEFTOVER', 2, '2025-02-08T04:00:00Z', 'DISCARD');
  const reversed = await log('DISPLAY', 99, '2025-02-10T04:00:00Z');
  const receipt = await db.prepare("INSERT INTO custody_receipts (receipt_number,source_type,source_reference,action,actor_id,actor_role,station,device_id,created_at) VALUES ('REPORT-REVERSED','SERVICE_LOG',?,'DISPLAY','waiter-1','WAITER','WAITER','test',?)").run(`SERVICE-${reversed}`, '2025-02-10T04:00:00Z');
  await db.prepare('INSERT INTO reversals (receipt_id,created_at) VALUES (?,?)').run(receipt.lastInsertRowid, '2025-02-10T05:00:00Z');
  const food = await db.prepare("INSERT INTO takeout_items (name,kind,unit,created_at,updated_at) VALUES ('Report Bilao','Bilao','bilao',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)").run();
  await db.prepare("INSERT INTO takeout_movements (takeout_item_id,action,quantity,unit,raw_kilos,cooked_kilos,actor_id,created_at) VALUES (?,'PREPARE',4,'bilao',20,NULL,'kitchen-1','2025-02-10T04:00:00Z')").run(food.lastInsertRowid);
  await db.prepare("INSERT INTO takeout_movements (takeout_item_id,action,quantity,unit,cooked_kilos,actor_id,created_at) VALUES (?,'SERVE',-2,'bilao',1.5,'kitchen-1','2025-02-10T04:00:00Z')").run(food.lastInsertRowid);
  await db.prepare("INSERT INTO takeout_movements (takeout_item_id,action,quantity,unit,actor_id,created_at) VALUES (?,'SERVE',-1,'bilao','kitchen-1','2025-02-10T04:00:00Z')").run(food.lastInsertRowid);
  const purchase = await db.prepare("INSERT INTO purchase_requests (reference,status,total_estimate,prepared_by,created_at,approved_at) VALUES ('REPORT-COST','APPROVED',100,'accountant-1','2025-02-10T04:00:00Z','2025-02-10T04:00:00Z')").run();
  await db.prepare("INSERT INTO payments (reference,purchase_request_id,amount,method,status,prepared_by,created_at,released_at) VALUES ('REPORT-PAYMENT',?,80,'CASH','RELEASED','accountant-1','2025-02-10T04:00:00Z','2025-02-10T04:00:00Z')").run(purchase.lastInsertRowid);
  const response = await request('/api/reports/summary' + custom, 'accountant-1');
  assert.equal(response.status, 200);
  const summary = await response.json();
  assert.deepEqual(summary.current, { waste: 4, kilos_out: 6.5, unweighed_takeouts: 1, estimated: 100, paid: 80 });
  assert.equal(summary.previous.kilos_out, 8); assert.equal(summary.previous.waste, 2);
  assert.deepEqual(summary.range.previous, { start: '2025-02-08', end: '2025-02-09' });
  assert.equal((await request('/api/reports/summary', 'waiter-1')).status, 403);
});
test('custom dates filter reports and exported CSV consistently, and quarterly reports work', async () => {
  const waste = await (await request('/api/reports/waste' + custom)).json();
  assert.equal(waste.totalWaste, 4);
  const csv = await (await request('/api/reports/export' + custom + '&type=waste')).text();
  assert.ok(csv.includes('2025-02-10')); assert.ok(!csv.includes('2025-02-08'));
  for (const endpoint of ['summary', 'waste', 'inventory-turnover', 'cost-tracking', 'fulfillment-times', 'service-cost']) {
    assert.equal((await request(`/api/reports/${endpoint}?period=quarterly`)).status, 200, endpoint);
    assert.equal((await request(`/api/reports/${endpoint}?period=custom&start=2025-02-30&end=2025-03-01`)).status, 400, endpoint);
  }
});
