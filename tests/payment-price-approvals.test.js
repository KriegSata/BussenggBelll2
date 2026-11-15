const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createTestDatabase } = require('./helpers/postgres');
let db, server, cleanup, base;
before(async () => {
  cleanup = await createTestDatabase();
  const connection = require('../src/db');
  db = connection.db;
  await connection.ready;
  server = require('../src/server').server;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (db) await db.close();
  if (cleanup) await cleanup();
});
async function request(path, body, actor = 'accountant-1', method = 'POST', key) {
  const response = await fetch(base + path, { method, headers: { 'x-user-id': actor, 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }, body: method === 'GET' ? undefined : JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}
async function invoice() {
  const added = await request('/api/purchases', { supplierId: 1, items: [{ stockItemId: 1, kilos: 3, estimatedPrice: 10 }] });
  assert.equal(added.status, 201);
  const id = added.body.purchase.id;
  assert.equal((await request(`/api/purchases/${id}/approve`, {}, 'manager-1')).status, 200);
  return db.prepare('SELECT * FROM purchase_items WHERE purchase_request_id=?').get(id);
}
const priceRequest = (item, price) => ({ invoice_id: item.purchase_request_id, purchase_item_id: item.id, original_price: 10, requested_price: price, quantity: 999, reason: 'Supplier revised the quote' });
const paymentRequest = (item, price, amount) => ({ purchaseRequestIds: [item.purchase_request_id], method: 'BANK', paid_amount: amount,
  priceAdjustments: [{ invoice_id: item.purchase_request_id, purchase_item_id: item.id, original_price: 10, actual_paid_price: price, reason_for_change: price === 10 ? null : 'Correction' }] });

test('Owner price review binds the real invoice item, rejects stale/repeated reviews, and supports decline', async () => {
  const item = await invoice();
  assert.equal((await request('/api/payments/request-price-approval', { ...priceRequest(item, 12), original_price: 5 })).status, 409);
  const created = await request('/api/payments/request-price-approval', priceRequest(item, 12), 'accountant-1', 'POST', 'price-request-key');
  assert.equal(created.status, 201);
  assert.equal(created.body.approval.quantity, 3);
  const replay = await request('/api/payments/request-price-approval', priceRequest(item, 12), 'accountant-1', 'POST', 'price-request-key');
  assert.equal(replay.body.approval.id, created.body.approval.id);
  const id = created.body.approval.id;
  assert.equal((await request(`/api/price-change/${id}/approve`, {})).status, 403);
  assert.equal((await request(`/api/price-change/${id}/approve`, {}, 'owner-1')).status, 200);
  assert.equal(Number((await db.prepare('SELECT draft_price FROM purchase_items WHERE id=?').get(item.id)).draft_price), 12);
  assert.equal((await request(`/api/price-change/${id}/approve`, {}, 'owner-1')).status, 409);
  const another = await request('/api/payments/request-price-approval', priceRequest(item, 14));
  assert.equal((await request(`/api/price-change/${another.body.approval.id}/decline`, {}, 'owner-1')).status, 200);
  assert.equal(Number((await db.prepare('SELECT draft_price FROM purchase_items WHERE id=?').get(item.id)).draft_price), 12);
});

test('batch payments use approved prices, reserve pending amounts, and require another reviewer before release', async () => {
  const item = await invoice();
  const before = await request('/api/reports/summary?period=monthly', undefined, 'owner-1', 'GET');
  assert.equal((await request('/api/payments/batch', paymentRequest(item, 12, 20))).status, 409);
  const approval = await request('/api/payments/request-price-approval', priceRequest(item, 12));
  assert.equal((await request(`/api/price-change/${approval.body.approval.id}/approve`, {}, 'owner-1')).status, 200);
  const payment = await request('/api/payments/batch', paymentRequest(item, 12, 20));
  assert.equal(payment.status, 201);
  const saved = payment.body.payments[0];
  assert.equal(saved.status, 'PENDING_APPROVAL');
  assert.equal(saved.approved_by, null);
  assert.equal(saved.paid_amount, 0);
  assert.equal(saved.remaining_balance, 16);
  assert.equal((await request('/api/payments/batch', paymentRequest(item, 12, 20))).status, 409);
  assert.equal((await request(`/api/payments/${saved.id}/release`, {})).status, 409);
  assert.equal((await request(`/api/payments/${saved.id}/approve`, {})).status, 403);
  assert.equal((await request(`/api/payments/${saved.id}/approve`, {}, 'manager-1')).status, 200);
  const released = await request(`/api/payments/${saved.id}/release`, {});
  assert.equal(released.status, 200);
  assert.equal(released.body.payment.paid_amount, 20);
  assert.equal((await db.prepare('SELECT status FROM purchase_requests WHERE id=?').get(item.purchase_request_id)).status, 'PARTIAL');
  const after = await request('/api/reports/summary?period=monthly', undefined, 'owner-1', 'GET');
  assert.equal(after.body.current.estimated, before.body.current.estimated);
  assert.equal((await request(`/api/payments/${saved.id}/release`, {})).status, 409);
});

test('draft price batches roll back on invalid items and declined payments release reserved balances', async () => {
  const item = await invoice();
  const change = { invoice_id: item.purchase_request_id, purchase_item_id: item.id, original_price: 10, draft_price: 10.4 };
  const invalid = await request('/api/purchases/draft-prices', { priceChanges: [change, { ...change, purchase_item_id: 999999 }] }, 'accountant-1', 'PUT');
  assert.equal(invalid.status, 404);
  assert.equal((await db.prepare('SELECT draft_price FROM purchase_items WHERE id=?').get(item.id)).draft_price, null);
  assert.equal((await request('/api/purchases/draft-prices', { priceChanges: [{ ...change, draft_price: 12 }] }, 'accountant-1', 'PUT')).status, 409);
  assert.equal((await request('/api/purchases/draft-prices', { priceChanges: [change] }, 'accountant-1', 'PUT')).status, 200);
  const payment = await request('/api/payments/batch', paymentRequest(item, 10.4, 20));
  assert.equal(payment.status, 201);
  const id = payment.body.payments[0].id;
  assert.equal((await request(`/api/payments/${id}/decline`, {}, 'manager-1')).status, 200);
  const listing = await request('/api/purchases?status=PENDING_PAYMENT', undefined, 'accountant-1', 'GET');
  assert.equal(listing.body.purchases.find(row => row.id === item.purchase_request_id).payment_total, 0);
  assert.equal((await request('/api/payments/batch', paymentRequest(item, 10.4, 20))).status, 201);
});
