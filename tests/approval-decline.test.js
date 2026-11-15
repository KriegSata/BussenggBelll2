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
const post = (path, actor = 'owner-1') => fetch(base + path, { method: 'POST', headers: { 'x-user-id': actor, 'content-type': 'application/json' }, body: '{}' });
test('decline persists for stock requests, purchases and payments and cannot approve a declined entry', async () => {
  const request = await db.prepare("INSERT INTO requests (reference,service,requested_by,created_at) VALUES ('DECLINE-REQ','LUNCH','manager-1',CURRENT_TIMESTAMP)").run();
  const purchase = await db.prepare("INSERT INTO purchase_requests (reference,prepared_by,created_at) VALUES ('DECLINE-PR','accountant-1',CURRENT_TIMESTAMP)").run();
  const payment = await db.prepare("INSERT INTO payments (reference,purchase_request_id,amount,method,prepared_by,created_at) VALUES ('DECLINE-PAY',?,10,'CASH','accountant-1',CURRENT_TIMESTAMP)").run(purchase.lastInsertRowid);
  for (const [kind, table, entry] of [['requests', 'requests', request], ['purchases', 'purchase_requests', purchase], ['payments', 'payments', payment]]) {
    const path = `/api/${kind}/${entry.lastInsertRowid}`;
    assert.equal((await post(path + '/decline', 'kitchen-1')).status, 403);
    assert.equal((await post(path + '/decline')).status, 200);
    assert.equal((await db.prepare(`SELECT status FROM ${table} WHERE id = ?`).get(entry.lastInsertRowid)).status, 'DECLINED');
    assert.equal((await post(path + '/approve')).status, 409);
    assert.equal((await post(path + '/decline')).status, 409);
  }
});
test('preparer cannot decline their own purchase or payment', async () => {
  const purchase = await db.prepare("INSERT INTO purchase_requests (reference,prepared_by,created_at) VALUES ('DECLINE-OWN-PR','owner-1',CURRENT_TIMESTAMP)").run();
  const payment = await db.prepare("INSERT INTO payments (reference,purchase_request_id,amount,method,prepared_by,created_at) VALUES ('DECLINE-OWN-PAY',?,10,'CASH','owner-1',CURRENT_TIMESTAMP)").run(purchase.lastInsertRowid);
  assert.equal((await post(`/api/purchases/${purchase.lastInsertRowid}/decline`)).status, 403);
  assert.equal((await post(`/api/payments/${payment.lastInsertRowid}/decline`)).status, 403);
});
