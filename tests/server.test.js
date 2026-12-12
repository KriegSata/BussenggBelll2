const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tong-tests-"));
process.env.TONG_DATA_DIR = testDataDir;
let server, db, cleanupDatabase;

let baseUrl;
let address;

test.before(async () => {
  cleanupDatabase = await require("./helpers/postgres").createTestDatabase();
  ({ server } = require("../src/server"));
  ({ db } = require("../src/db"));
  await require('../src/database/migrate').ready;
  await new Promise((resolve) => server.listen(0, resolve));
  address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

test.after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await db.close();
  await cleanupDatabase();
  assert.ok(path.resolve(testDataDir).startsWith(path.resolve(os.tmpdir()) + path.sep));
  fs.rmSync(testDataDir, { recursive: true, force: true });
});

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { "content-type": "application/json", "x-user-id": "owner-1", ...(options.headers || {}) }
  });
  return { response, body: await response.json() };
}

test('waiter batch displays persist, retry safely, undo, and serialize competing allocations', async () => {
  const stock = await request('/api/inventory/manage', { method: 'POST', body: JSON.stringify({ action: 'add', name: 'Allocation test dish', category: 'raw food', unit: 'kg', onHand: 20, reorderPoint: 0, usualPrice: 10, reason: 'Test opening count' }) });
  assert.equal(stock.response.status, 200);
  const cooked = await request('/api/batches', { method: 'POST', headers: { 'x-user-id': 'kitchen-1' }, body: JSON.stringify({ stockItemId: stock.body.item.id, rawKilos: 10, cookedKilos: 8, freezerKilos: 2, service: 'DINNER' }) });
  assert.equal(cooked.response.status, 201);
  const batchId = cooked.body.batch.id;
  const endpoint = `/api/batches/${batchId}/display`;
  const batch = async () => (await request('/api/cooked-batches', { headers: { 'x-user-id': 'waiter-1' } })).body.batches.find(row => row.id === batchId);
  assert.equal((await batch()).standby, 6);
  const options = { method: 'POST', headers: { 'x-user-id': 'waiter-1', 'idempotency-key': 'batch-display-retry' }, body: JSON.stringify({ kilos: 3 }) };
  const displayed = await request(endpoint, options);
  assert.equal(displayed.response.status, 201);
  assert.equal((await request(endpoint, options)).body.receipt.id, displayed.body.receipt.id);
  assert.deepEqual([(await batch()).display, (await batch()).standby], [3, 3]);
  assert.equal((await request(`/api/custody/${displayed.body.receipt.id}/undo`, { method: 'POST', headers: { 'x-user-id': 'waiter-1' } })).response.status, 200);
  assert.equal((await batch()).standby, 6);
  const competing = await Promise.all(['display-a', 'display-b'].map(key => request(endpoint, { method: 'POST', headers: { 'x-user-id': 'waiter-1', 'idempotency-key': key }, body: JSON.stringify({ kilos: 4 }) })));
  assert.deepEqual(competing.map(result => result.response.status).sort(), [201, 409]);
  assert.equal((await batch()).standby, 2);
  assert.equal((await request(endpoint, { method: 'POST', headers: { 'x-user-id': 'kitchen-1' }, body: JSON.stringify({ kilos: 1 }) })).response.status, 403);
  assert.equal((await request('/api/cooked-batches', { headers: { 'x-user-id': 'accountant-1' } })).response.status, 403);
});

test("health endpoint responds", async () => {
  const { response, body } = await request("/api/health");
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
});

test('inventory management is restricted and persists edits, visibility, order and removal without losing history', async () => {
  const manage = (body, user = 'manager-1', submissionKey) => request('/api/inventory/manage', { method: 'POST', headers: { 'x-user-id': user, ...(submissionKey ? { 'idempotency-key': submissionKey } : {}) }, body: JSON.stringify(body) });
  for (const user of ['kitchen-1', 'waiter-1', 'accountant-1']) {
    assert.equal((await request('/api/inventory/manage', { headers: { 'x-user-id': user } })).response.status, 403);
    assert.equal((await manage({ action: 'hide', id: 1 }, user)).response.status, 403);
  }
  const fields = { name: 'Managed fish', category: 'raw food', unit: 'kg', onHand: 4, reorderPoint: 1, usualPrice: 50, reason: 'Opening count' };
  const created = await manage({ action: 'add', ...fields }, 'manager-1', 'inventory-add');
  assert.equal(created.response.status, 200);
  const itemId = created.body.item.id;
  assert.equal((await manage({ action: 'add', ...fields }, 'manager-1', 'inventory-add')).body.item.id, itemId);
  assert.equal((await manage({ action: 'edit', id: itemId, ...fields, name: 'Managed fish edited', onHand: 5, reason: '' })).response.status, 400);
  assert.equal((await manage({ action: 'edit', id: itemId, ...fields, expectedOnHand: 3 })).response.status, 400);
  const edited = await manage({ action: 'edit', id: itemId, ...fields, name: 'Managed fish edited', onHand: 5 }, 'owner-1');
  assert.equal(edited.body.item.onHand, 5);
  assert.equal((await db.prepare("SELECT SUM(kilos) AS kilos FROM inventory_ledger WHERE stock_item_id = ? AND action = 'MANUAL_ADJUSTMENT'").get(itemId)).kilos, 5);
  assert.equal((await manage({ action: 'hide', id: itemId })).body.item.visible, 0);
  assert.equal((await request('/api/inventory')).body.items.find(item => item.id === itemId).visible, 0);
  assert.equal((await manage({ action: 'show', id: itemId })).body.item.visible, 1);
  const list = async () => (await request('/api/inventory/manage')).body.items;
  const before = (await list()).filter(item => item.category === 'raw food' && item.itemType === 'RAW' && !item.removed).map(item => item.id);
  const moved = await manage({ action: 'up', id: itemId }, 'manager-1', 'inventory-move');
  assert.equal(moved.response.status, 200);
  const after = (await list()).filter(item => item.category === 'raw food' && item.itemType === 'RAW' && !item.removed).map(item => item.id);
  assert.equal(after.indexOf(itemId), before.indexOf(itemId) - 1);
  await manage({ action: 'up', id: itemId }, 'manager-1', 'inventory-move');
  assert.deepEqual((await list()).filter(item => item.category === 'raw food' && item.itemType === 'RAW' && !item.removed).map(item => item.id), after);
  assert.equal((await manage({ action: 'remove', id: itemId })).body.item.removed, 1);
  assert.ok(!(await request('/api/inventory')).body.items.some(item => item.id === itemId));
  assert.equal((await db.prepare('SELECT name FROM stock_items WHERE id = ?').get(itemId)).name, 'Managed fish edited');
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM inventory_ledger WHERE stock_item_id = ?').get(itemId)).count, 2);
  for (const [endpoint, body] of [
    ['/api/requests', { items: [{ stockItemId: itemId, kilos: 1 }] }],
    ['/api/deliveries', { items: [{ name: 'Managed fish edited', kilos: 1 }] }],
    ['/api/batches', { stockItemId: itemId, rawKilos: 1, cookedKilos: 1 }],
    ['/api/service-logs', { stockItemId: itemId, kind: 'REFILL', kilos: 1 }]
  ]) assert.equal((await request(endpoint, { method: 'POST', body: JSON.stringify(body) })).response.status, 400, endpoint);
  assert.equal((await manage({ action: 'restore', id: itemId })).body.item.removed, 0);
  assert.equal((await request('/api/inventory')).body.items.find(item => item.id === itemId).onHand, 5);
  assert.ok((await db.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE entity_type = 'stock_item' AND entity_id = ?").get(String(itemId))).count >= 7);
  assert.equal((await manage({ action: 'add', ...fields, name: 'Water' })).response.status, 400);
  assert.equal((await manage({ action: 'edit', id: itemId, ...fields, name: 'Shrimp' })).response.status, 400);
  const delivery = await request('/api/deliveries', { method: 'POST', body: JSON.stringify({ items: [{ stockItemId: itemId, kilos: 1 }] }) });
  assert.equal(delivery.response.status, 201);
  assert.equal((await manage({ action: 'edit', id: itemId, ...fields, onHand: 7, reason: 'Physical stock count' })).response.status, 200);
  assert.equal((await request(`/api/custody/${delivery.body.receipt.id}/undo`, { method: 'POST' })).response.status, 409);
});

test('only manager and admin handle every stock request action, including legacy kitchen requests', async () => {
  const body = JSON.stringify({ items: [{ stockItemId: 1, kilos: 1 }] });
  const created = await request('/api/requests', { method: 'POST', body });
  assert.equal(created.response.status, 201);
  const requestId = created.body.request.id;
  for (const user of ['kitchen-1', 'waiter-1', 'accountant-1']) {
    const headers = { 'x-user-id': user };
    assert.equal((await request('/api/requests', { headers })).response.status, 403);
    assert.equal((await request('/api/requests', { method: 'POST', headers, body })).response.status, 403);
    for (const action of ['approve', 'return', 'cancel', 'reserve', 'received']) {
      assert.equal((await request(`/api/requests/${requestId}/${action}`, { method: 'POST', headers })).response.status, 403, `${user}: ${action}`);
    }
  }
  // Managers can finish pre-existing requests originally entered by kitchen.
  await db.prepare("UPDATE requests SET requested_by = 'kitchen-1' WHERE id = ?").run(requestId);
  assert.equal((await request(`/api/requests/${requestId}/approve`, { method: 'POST', headers: { 'x-user-id': 'manager-1' } })).response.status, 200);
  assert.equal((await request(`/api/requests/${requestId}/reserve`, { method: 'POST' })).response.status, 200);
  const received = await request(`/api/requests/${requestId}/received`, { method: 'POST', headers: { 'x-user-id': 'manager-1' } });
  assert.equal(received.response.status, 200);
  assert.equal(received.body.request.received_by, 'manager-1');
});

test('stock request rows retain edited prices and descriptions and calculate totals on the server', async () => {
  const items = [
    { stockItemId: 1, kilos: 3, unitPrice: 123.45, description: 'Fresh shrimp' },
    { stockItemId: 2, kilos: 2, unitPrice: 0, description: 'No charge' }
  ];
  const options = { method: 'POST', headers: { 'idempotency-key': 'request-table-test' }, body: JSON.stringify({ items, totalCost: 1 }) };
  const created = await request('/api/requests', options);
  assert.equal(created.response.status, 201);
  assert.equal(created.body.request.totalCost, 370.35);
  assert.equal(created.body.request.totalQuantity, 5);
  assert.equal((await request('/api/requests', options)).body.request.id, created.body.request.id);
  const saved = (await request('/api/requests')).body.requests.find(row => row.id === created.body.request.id);
  assert.equal(saved.total_cost, 370.35);
  assert.equal(saved.items[0].unitPrice, 123.45);
  assert.equal(saved.items[0].description, 'Fresh shrimp');
  assert.equal(saved.items[0].unit, 'kg');
  assert.equal(saved.items[1].unitPrice, 0);
  assert.equal((await request('/api/inventory')).body.items.find(row => row.id === 1).recentPrice, 123.45);
  for (const kilos of ['', null, false, 0, -1, 1.5, 'abc']) {
    const invalid = await request('/api/requests', { method: 'POST', body: JSON.stringify({ items: [{ ...items[0], kilos }] }) });
    assert.equal(invalid.response.status, 400, `quantity ${kilos}`);
  }
  for (const unitPrice of ['', null, false, -1, 1.234, 'abc', 1e14]) {
    assert.equal((await request('/api/requests', { method: 'POST', body: JSON.stringify({ items: [{ ...items[0], unitPrice }] }) })).response.status, 400, `price ${unitPrice}`);
  }
  assert.equal((await request('/api/requests', { method: 'POST', body: JSON.stringify({ items: [items[0], items[0]] }) })).response.status, 400);
});

test('inventory uses two buckets and receiving preserves the selected bucket', async () => {
  const bootstrap = (await request('/api/bootstrap')).body;
  assert.deepEqual(bootstrap.buckets, ['raw food', 'grocery (food & non-food)']);
  assert.ok(bootstrap.items.every(item => bootstrap.buckets.includes(item.category)));
  const created = await request('/api/deliveries', { method: 'POST', body: JSON.stringify({ items: [
    { name: 'Dishwashing soap', category: 'grocery (food & non-food)', kilos: 2 },
    { name: 'Fresh crab', category: 'raw food', kilos: 3 }
  ] }) });
  assert.equal(created.response.status, 201);
  const items = (await request('/api/inventory')).body.items;
  assert.equal(items.find(item => item.name === 'Dishwashing soap').category, 'grocery (food & non-food)');
  assert.equal(items.find(item => item.name === 'Fresh crab').category, 'raw food');
  const invalid = await request('/api/deliveries', { method: 'POST', body: JSON.stringify({ items: [{ name: 'Invalid bucket', category: 'Other', kilos: 1 }] }) });
  assert.equal(invalid.response.status, 400);
});

test('ice and water keep delivery history without stock balances, ledger movements or forecasts', async () => {
  const ice = await db.prepare("INSERT INTO stock_items (name, category, on_hand, reserved, freezer) VALUES ('Ice', 'grocery (food & non-food)', 40, 2, 1)").run();
  const before = (await request('/api/dashboard')).body.onHand;
  const created = await request('/api/deliveries', { method: 'POST', body: JSON.stringify({ items: [{ name: '  ICE  ', kilos: 5 }, { name: 'Water', kilos: 10 }] }) });
  assert.equal(created.response.status, 201);
  assert.equal(created.body.receipt.items_json.includes('Water'), true);
  assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id = ?').get(ice.id)).on_hand, 40);
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM inventory_ledger WHERE reference = ?").get(created.body.delivery.reference)).count, 0);
  assert.equal((await request('/api/dashboard')).body.onHand, before);
  for (const endpoint of ['/api/inventory', '/api/bootstrap']) {
    assert.ok((await request(endpoint)).body.items.every(item => !['Ice', 'Water'].includes(item.name)));
  }
  assert.ok((await request('/api/reports/inventory-turnover')).body.turnover.every(item => !['Ice', 'Water'].includes(item.name)));
  assert.ok((await request('/api/reports/forecast')).body.forecast.every(item => !['Ice', 'Water'].includes(item.name)));
  const csv = await (await fetch(`${baseUrl}/api/reports/export?type=inventory`)).text();
  assert.ok(!csv.includes('Ice,') && !csv.includes('Water,'));
  assert.equal((await request('/api/requests', { method: 'POST', body: JSON.stringify({ items: [{ stockItemId: ice.id, kilos: 1 }] }) })).response.status, 400);
  assert.equal((await request('/api/batches', { method: 'POST', body: JSON.stringify({ stockItemId: ice.id, rawKilos: 1, cookedKilos: 1 }) })).response.status, 400);
  assert.equal((await request('/api/service-logs', { method: 'POST', body: JSON.stringify({ stockItemId: ice.id, kind: 'REFILL', kilos: 1 }) })).response.status, 400);
  assert.equal((await request(`/api/custody/${created.body.receipt.id}/undo`, { method: 'POST' })).response.status, 200);
  assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id = ?').get(ice.id)).on_hand, 40);
});

test("bootstrap provides all station users and inventory", async () => {
  const { response, body } = await request("/api/bootstrap");
  assert.equal(response.status, 200);
  assert.equal(body.users.length, 6);
  assert.ok(body.items.some((item) => item.name === "Shrimp"));
});

test("Kitchen receives deliveries while Accountant gets read-only delivery rows", async () => {
  const before = (await request("/api/inventory")).body.items.find((item) => item.name === "Rice").onHand;
  const delivery = await request("/api/deliveries", {
    method: "POST",
    headers: { "x-user-id": "kitchen-1" },
    body: JSON.stringify({ supplierName: "Pasil Seafood Market", photoPath: "receipt.jpg", items: [{ stockItemId: 5, kilos: 4, acceptedKilos: 4, rejectedKilos: 0 }] })
  });
  assert.equal(delivery.response.status, 201);
  assert.equal(delivery.body.receipt.action, "DELIVERY_RECEIVED");
  assert.equal(delivery.body.receipt.actor_id, "kitchen-1");
  const after = (await request("/api/inventory")).body.items.find((item) => item.name === "Rice").onHand;
  assert.equal(after, before + 4);
  const custody = await request(`/api/custody?sourceReference=${encodeURIComponent(delivery.body.delivery.reference)}`);
  assert.equal(custody.body.receipts.length, 1);
  assert.equal(custody.body.receipts[0].actor_name, "Kitchen Lead");
  assert.equal(custody.body.receipts[0].service, null);
  const view = await request('/api/deliveries', { headers: { 'x-user-id': 'accountant-1' } });
  assert.equal(view.response.status, 200);
  assert.ok(view.body.deliveries.some(row => row.reference === delivery.body.delivery.reference && row.item_name === 'Rice' && row.accepted_kilos === 4));
  assert.equal((await request('/api/deliveries', { headers: { 'x-user-id': 'kitchen-1' } })).response.status, 403);
  assert.equal((await request('/api/deliveries', { method: 'POST', headers: { 'x-user-id': 'accountant-1' }, body: JSON.stringify({ items: [{ stockItemId: 5, kilos: 1 }] }) })).response.status, 403);
});

test('activity receipts expose cooking and service periods, including correction notes', async () => {
  const created = await request('/api/service-logs', { method: 'POST', headers: { 'x-user-id': 'waiter-1' }, body: JSON.stringify({ kind: 'REFILL', stockItemId: 1, kilos: 1, service: 'CATERING' }) });
  assert.equal(created.response.status, 201);
  const correction = await request(`/api/custody/${created.body.receipt.id}/correct`, { method: 'POST', body: JSON.stringify({ condition: 'Clarification' }) });
  assert.equal(correction.response.status, 201);
  const serviceHistory = await request(`/api/custody?sourceReference=${created.body.receipt.source_reference}`);
  assert.equal(serviceHistory.body.receipts.length, 2);
  assert.ok(serviceHistory.body.receipts.every(receipt => receipt.service === 'CATERING'));
  assert.equal(serviceHistory.body.receipts.find(receipt => receipt.action === 'REFILL').actor_id, 'waiter-1');
  const batch = await request('/api/batches', { method: 'POST', body: JSON.stringify({ stockItemId: 2, rawKilos: 1, cookedKilos: 1, service: 'DINNER' }) });
  assert.equal(batch.response.status, 201);
  const cookingHistory = await request(`/api/custody?sourceReference=${batch.body.batch.reference}`);
  assert.equal(cookingHistory.body.receipts[0].service, 'DINNER');
});

test("maker-checker blocks accountant from approving a purchase request", async () => {
  const created = await request("/api/requests", {
    method: "POST",
    headers: { "x-user-id": "manager-1" },
    body: JSON.stringify({ service: "DINNER", items: [{ stockItemId: 1, kilos: 2 }] })
  });
  assert.equal(created.response.status, 201);
  const response = await request(`/api/requests/${created.body.request.id}/approve`, { method: "POST", headers: { "x-user-id": "accountant-1" } });
  assert.equal(response.response.status, 403);
});

test("purchase approval and payment release preserve maker-checker custody", async () => {
  const purchase = await request("/api/purchases", {
    method: "POST",
    headers: { "x-user-id": "accountant-1" },
    body: JSON.stringify({ supplierId: 1, items: [{ stockItemId: 1, kilos: 3, estimatedPrice: 350 }] })
  });
  assert.equal(purchase.response.status, 201);
  const approved = await request(`/api/purchases/${purchase.body.purchase.id}/approve`, {
    method: "POST",
    headers: { "x-user-id": "manager-1" }
  });
  assert.equal(approved.response.status, 200);
  const payment = await request("/api/payments", {
    method: "POST",
    headers: { "x-user-id": "accountant-1" },
    body: JSON.stringify({ purchaseRequestId: purchase.body.purchase.id, amount: 1050, method: "GCASH" })
  });
  assert.equal(payment.response.status, 201);
  assert.equal(payment.body.payment.status, "APPROVED");
  const allowancePayment = await request("/api/payments", {
    method: "POST",
    headers: { "x-user-id": "accountant-1" },
    body: JSON.stringify({ purchaseRequestId: purchase.body.purchase.id, amount: 52.5, method: "GCASH" })
  });
  assert.equal(allowancePayment.response.status, 201);
  for (const user of ['owner-1', 'manager-1', 'accountant-1']) {
    const headers = { 'x-user-id': user };
    const purchases = await request('/api/purchases', { headers });
    assert.equal(purchases.response.status, 200);
    const listedPurchase = purchases.body.purchases.find(row => row.id === purchase.body.purchase.id);
    assert.equal(listedPurchase.authorization_limit, 1102.5);
    assert.equal(listedPurchase.payment_total, 1102.5);
    const payments = await request('/api/payments', { headers });
    assert.equal(payments.response.status, 200);
    const listedPayment = payments.body.payments.find(row => row.id === payment.body.payment.id);
    assert.equal(listedPayment.authorization_limit, 1102.5);
    assert.equal(listedPayment.payment_total, 1102.5);
  }
  const overLimit = await request("/api/payments", {
    method: "POST",
    headers: { "x-user-id": "accountant-1" },
    body: JSON.stringify({ purchaseRequestId: purchase.body.purchase.id, amount: 0.01, method: "GCASH" })
  });
  assert.equal(overLimit.response.status, 409);
  const released = await request(`/api/payments/${payment.body.payment.id}/release`, {
    method: "POST",
    headers: { "x-user-id": "accountant-1" }
  });
  assert.equal(released.response.status, 200);
  assert.equal(released.body.payment.status, "RELEASED");
  const custody = await request(`/api/custody?sourceReference=${encodeURIComponent(payment.body.payment.reference)}`);
  assert.ok(custody.body.receipts.some((receipt) => receipt.action === "PAYMENT_RELEASED"));
});

test('batch payment stores partial amount, preserves invoice balance, and keeps invoice payable', async () => {
  const purchase = await request('/api/purchases', {
    method: 'POST', headers: { 'x-user-id': 'accountant-1' },
    body: JSON.stringify({ supplierId: 1, items: [{ stockItemId: 1, kilos: 3, estimatedPrice: 300 }] })
  });
  assert.equal(purchase.response.status, 201);
  const invoiceId = purchase.body.purchase.id;
  const approved = await request(`/api/purchases/${invoiceId}/approve`, { method: 'POST', headers: { 'x-user-id': 'manager-1' } });
  assert.equal(approved.response.status, 200);
  const line = await db.prepare('SELECT id, estimated_price FROM purchase_items WHERE purchase_request_id = ?').get(invoiceId);
  const paid = await request('/api/payments/batch', {
    method: 'POST', headers: { 'x-user-id': 'accountant-1' },
    body: JSON.stringify({ purchaseRequestIds: [invoiceId], method: 'BANK', paid_amount: 700,
      priceAdjustments: [{ invoice_id: invoiceId, purchase_item_id: line.id, original_price: line.estimated_price, actual_paid_price: line.estimated_price, reason_for_change: null }] })
  });
  assert.equal(paid.response.status, 201);
  assert.equal(paid.body.payments[0].paid_amount, 0);
  assert.equal(paid.body.payments[0].status, 'PENDING_APPROVAL');
  const paymentId = paid.body.payments[0].id;
  assert.equal((await request(`/api/payments/${paymentId}/release`, { method: 'POST', headers: { 'x-user-id': 'accountant-1' } })).response.status, 409);
  assert.equal((await request(`/api/payments/${paymentId}/approve`, { method: 'POST', headers: { 'x-user-id': 'accountant-1' } })).response.status, 403);
  assert.equal((await request(`/api/payments/${paymentId}/approve`, { method: 'POST', headers: { 'x-user-id': 'manager-1' } })).response.status, 200);
  const released = await request(`/api/payments/${paymentId}/release`, { method: 'POST', headers: { 'x-user-id': 'accountant-1' } });
  assert.equal(released.response.status, 200);
  assert.equal(released.body.payment.paid_amount, 700);
  assert.equal(paid.body.payments[0].remaining_balance, 200);
  const purchases = await request('/api/purchases?status=PENDING_PAYMENT');
  const stillPending = purchases.body.purchases.find(row => row.id === invoiceId);
  assert.equal(stillPending.status, 'PARTIAL');
  const history = await request('/api/payments');
  const entry = history.body.payments.find(row => row.purchase_request_id === invoiceId);
  assert.equal(entry.payment_total, 700);
  assert.equal(entry.remaining_balance, 200);
});

test("kiosk opens without authentication headers", async () => {
  const response = await fetch(`${baseUrl}/api/bootstrap`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).users.length, 6);
});

test("simultaneous keyed deliveries save once and replay the same receipt", async () => {
  const before = (await request('/api/inventory')).body.items.find((item) => item.id === 5).onHand;
  const options = { method: 'POST', headers: { 'idempotency-key': 'duplicate-delivery', 'x-user-id': 'kitchen-1' }, body: JSON.stringify({ supplierName: 'Test supplier', items: [{ stockItemId: 5, kilos: 3 }] }) };
  const results = await Promise.all(Array.from({ length: 6 }, () => request('/api/deliveries', options)));
  assert.ok(results.every((result) => result.response.status === 201));
  assert.equal(new Set(results.map((result) => result.body.receipt.id)).size, 1);
  const after = (await request('/api/inventory')).body.items.find((item) => item.id === 5).onHand;
  assert.equal(after, before + 3);
  const conflict = await request('/api/deliveries', { ...options, body: JSON.stringify({ supplierName: 'Different supplier', items: [{ stockItemId: 5, kilos: 3 }] }) });
  assert.equal(conflict.response.status, 409);
});

test("delivery undo restores stock once and retains a linked receipt", async () => {
  const before = (await request('/api/inventory')).body.items.find((item) => item.id === 5).onHand;
  const created = await request('/api/deliveries', { method: 'POST', body: JSON.stringify({ supplierName: 'Undo supplier', deviceId: 'test-device', items: [{ stockItemId: 5, kilos: 2 }] }) });
  assert.equal(created.body.receipt.device_id, 'test-device');
  const undoPath = `/api/custody/${created.body.receipt.id}/undo`;
  const reversed = await request(undoPath, { method: 'POST', headers: { 'idempotency-key': 'undo-delivery' } });
  assert.equal(reversed.response.status, 200);
  assert.equal(reversed.body.receipt.correction_of, created.body.receipt.id);
  assert.equal((await request(undoPath, { method: 'POST', headers: { 'idempotency-key': 'undo-delivery' } })).response.status, 200);
  assert.equal((await request(undoPath, { method: 'POST' })).response.status, 409);
  assert.equal((await request('/api/inventory')).body.items.find((item) => item.id === 5).onHand, before);
  assert.equal((await request(`/api/custody?sourceReference=${created.body.delivery.reference}`)).body.receipts.length, 2);
});

test("batch undo restores raw and freezer inventory and cooked totals", async () => {
  const before = (await request('/api/inventory')).body.items.find((item) => item.id === 1);
  const cooked = (await request('/api/dashboard')).body.cooked;
  const created = await request('/api/batches', { method: 'POST', headers: { 'idempotency-key': 'batch-create' }, body: JSON.stringify({ stockItemId: 1, rawKilos: 2, cookedKilos: 1.5, freezerKilos: 0.5 }) });
  assert.equal(created.response.status, 201);
  assert.equal((await request('/api/dashboard')).body.cooked, cooked + 1.5);
  const reversed = await request(`/api/custody/${created.body.receipt.id}/undo`, { method: 'POST', headers: { 'idempotency-key': 'batch-undo' } });
  assert.equal(reversed.response.status, 200);
  const after = (await request('/api/inventory')).body.items.find((item) => item.id === 1);
  assert.equal(after.onHand, before.onHand);
  assert.equal(after.freezer, before.freezer);
  assert.equal((await request('/api/dashboard')).body.cooked, cooked);
});

test("inventory undo refuses later dependent handoffs", async () => {
  const delivery = await request('/api/deliveries', { method: 'POST', body: JSON.stringify({ items: [{ stockItemId: 1, kilos: 1 }] }) });
  await request('/api/batches', { method: 'POST', body: JSON.stringify({ stockItemId: 1, rawKilos: 1, cookedKilos: 0.8 }) });
  assert.equal((await request(`/api/custody/${delivery.body.receipt.id}/undo`, { method: 'POST' })).response.status, 409);
});

test("stock conflicts and invalid freezer allocation do not write batches", async () => {
  const before = (await request('/api/inventory')).body.items.find((item) => item.id === 1);
  const conflict = await request('/api/batches', { method: 'POST', headers: { 'idempotency-key': 'invalid-batch' }, body: JSON.stringify({ stockItemId: 1, rawKilos: before.onHand + 10, cookedKilos: 1 }) });
  assert.equal(conflict.response.status, 409);
  const invalid = await request('/api/batches', { method: 'POST', body: JSON.stringify({ stockItemId: 1, rawKilos: 1, cookedKilos: 0.5, freezerKilos: 1 }) });
  assert.equal(invalid.response.status, 400);
  assert.deepEqual((await request('/api/inventory')).body.items.find((item) => item.id === 1), before);
  const retry = await request('/api/batches', { method: 'POST', headers: { 'idempotency-key': 'invalid-batch' }, body: JSON.stringify({ stockItemId: 1, rawKilos: 1, cookedKilos: 0.5 }) });
  assert.equal(retry.response.status, 201);
});

test("service validation and undo keep waste totals consistent", async () => {
  const before = (await request('/api/dashboard')).body.waste;
  const input = { stockItemId: 1, kind: 'LEFTOVER', kilos: 1, decision: 'DISCARD' };
  assert.equal((await request('/api/service-logs', { method: 'POST', body: JSON.stringify(input) })).response.status, 400);
  const created = await request('/api/service-logs', { method: 'POST', headers: { 'idempotency-key': 'service-create' }, body: JSON.stringify({ ...input, reason: 'Test correction' }) });
  assert.equal(created.response.status, 201);
  assert.equal((await request('/api/dashboard')).body.waste, before + 1);
  const reversed = await request(`/api/custody/${created.body.receipt.id}/undo`, { method: 'POST' });
  assert.equal(reversed.response.status, 200);
  assert.equal((await request('/api/dashboard')).body.waste, before);
  assert.equal((await request(`/api/custody/${reversed.body.receipt.id}/undo`, { method: 'POST' })).response.status, 409);
});

test("manager can cancel drafts but cannot cancel approved requests", async () => {
  const headers = { 'x-user-id': 'manager-1' };
  const create = () => request('/api/requests', { method: 'POST', headers, body: JSON.stringify({ items: [{ stockItemId: 1, kilos: 1 }] }) });
  const draft = await create();
  assert.equal((await request(`/api/requests/${draft.body.request.id}/cancel`, { method: 'POST', headers })).response.status, 200);
  const progressed = await create();
  await request(`/api/requests/${progressed.body.request.id}/approve`, { method: 'POST' });
  assert.equal((await request(`/api/requests/${progressed.body.request.id}/cancel`, { method: 'POST', headers })).response.status, 409);
  assert.equal((await request(`/api/requests/${progressed.body.request.id}/reserve`, { method: 'POST' })).response.status, 200);
  assert.equal((await request(`/api/requests/${progressed.body.request.id}/reserve`, { method: 'POST' })).response.status, 409);
});

test("manager and admin can complete stock requests", async () => {
  const headers = { 'x-user-id': 'manager-1' };
  const created = await request('/api/requests', { method: 'POST', headers, body: JSON.stringify({ items: [{ stockItemId: 1, kilos: 1 }] }) });
  const requestId = created.body.request.id;
  await request(`/api/requests/${requestId}/approve`, { method: 'POST', headers: { 'x-user-id': 'manager-1' } });
  await request(`/api/requests/${requestId}/reserve`, { method: 'POST', headers: { 'x-user-id': 'manager-1' } });
  const received = await request(`/api/requests/${requestId}/received`, { method: 'POST', headers });
  assert.equal(received.response.status, 200);
  assert.equal(received.body.request.status, 'RECEIVED');
  assert.equal(received.body.request.received_by, 'manager-1');
  assert.equal((await request(`/api/requests/${requestId}/received`, { method: 'POST', headers: { 'x-user-id': 'manager-1' } })).response.status, 409);
});

test("a manually recorded receipt cannot manufacture an inventory reversal", async () => {
  const before = (await request('/api/inventory')).body.items;
  const manual = await request('/api/custody', { method: 'POST', body: JSON.stringify({ sourceType: 'BATCH', sourceReference: 'MANUAL-BATCH', action: 'RAW_RELEASED_TO_COOK', kilos: 100, items: [{ stockItemId: 1, rawKilos: 100, freezerKilos: 0 }] }) });
  assert.equal(manual.response.status, 201);
  assert.equal((await request(`/api/custody/${manual.body.receipt.id}/undo`, { method: 'POST' })).response.status, 409);
  assert.deepEqual((await request('/api/inventory')).body.items, before);
});

test("delivery accepts typed food names, reuses existing names, and retries without duplicates", async () => {
  const before = (await request('/api/inventory')).body.items.find((item) => item.id === 1).onHand;
  const options = { method: 'POST', headers: { 'idempotency-key': 'typed-food-delivery' }, body: JSON.stringify({ supplierName: 'Mixed delivery', items: [{ name: '  Fresh   Squid  ', kilos: 3 }, { name: 'shrimp', kilos: 2 }] }) };
  const created = await request('/api/deliveries', options);
  assert.equal(created.response.status, 201);
  const inventory = (await request('/api/inventory')).body.items;
  const squid = inventory.find((item) => item.name === 'Fresh Squid');
  assert.equal(squid.onHand, 3);
  assert.equal(squid.category, 'raw food');
  assert.equal(inventory.find((item) => item.id === 1).onHand, before + 2);
  const replay = await request('/api/deliveries', options);
  assert.equal(replay.body.receipt.id, created.body.receipt.id);
  assert.equal((await request('/api/inventory')).body.items.filter((item) => item.name.toLowerCase() === 'fresh squid').length, 1);
  const reversed = await request(`/api/custody/${created.body.receipt.id}/undo`, { method: 'POST' });
  assert.equal(reversed.response.status, 200);
  assert.equal((await request('/api/inventory')).body.items.find((item) => item.id === squid.id).onHand, 0);
  assert.equal((await request('/api/inventory')).body.items.find((item) => item.id === 1).onHand, before);
});

test("duplicate food rows roll back the delivery and any newly created stock", async () => {
  const before = (await request('/api/inventory')).body.items;
  const result = await request('/api/deliveries', { method: 'POST', headers: { 'idempotency-key': 'duplicate-food-rows' }, body: JSON.stringify({ items: [{ name: 'Rollback food', kilos: 1 }, { name: 'rollback food', kilos: 2 }] }) });
  assert.equal(result.response.status, 400);
  assert.deepEqual((await request('/api/inventory')).body.items, before);
});

test("waste report summarizes discarded leftovers by dish", async () => {
  const headers = { 'x-user-id': 'waiter-1' };
  await request('/api/service-logs', { method: 'POST', headers, body: JSON.stringify({ kind: 'LEFTOVER', stockItemId: 1, kilos: 4, decision: 'DISCARD', reason: 'spoiled' }) });
  const report = await request('/api/reports/waste?period=daily', { headers: { 'x-user-id': 'owner-1' } });
  assert.equal(report.response.status, 200);
  assert.ok(report.body.totalWaste >= 4);
  const shrimp = report.body.wasteByDish.find((row) => row.name === 'Shrimp');
  assert.ok(shrimp, 'expected Shrimp in waste report');
  assert.ok(shrimp.total_kilos >= 4);
});

test("inventory turnover report returns per-item ratios", async () => {
  const report = await request('/api/reports/inventory-turnover?period=monthly', { headers: { 'x-user-id': 'owner-1' } });
  assert.equal(report.response.status, 200);
  assert.equal(report.body.days, 30);
  assert.ok(Array.isArray(report.body.turnover));
  assert.ok(report.body.turnover.length > 0);
  assert.ok('turnover_ratio' in report.body.turnover[0]);
});

test("supplier performance report aggregates deliveries", async () => {
  await request('/api/deliveries', { method: 'POST', headers: { 'x-user-id': 'kitchen-1' }, body: JSON.stringify({ supplierName: 'Report Supplier', items: [{ stockItemId: 5, kilos: 2 }] }) });
  const report = await request('/api/reports/supplier-performance', { headers: { 'x-user-id': 'owner-1' } });
  assert.equal(report.response.status, 200);
  const supplier = report.body.suppliers.find((row) => row.supplier_name === 'Report Supplier');
  assert.ok(supplier, 'expected Report Supplier in performance report');
  assert.ok(supplier.delivery_count >= 1);
});

test("cost tracking report returns purchases, payments and variance", async () => {
  const report = await request('/api/reports/cost-tracking?period=monthly', { headers: { 'x-user-id': 'owner-1' } });
  assert.equal(report.response.status, 200);
  assert.ok(Array.isArray(report.body.purchases));
  assert.ok(Array.isArray(report.body.payments));
  assert.ok(Array.isArray(report.body.variance));
  assert.ok(report.body.summary && 'totalEstimated' in report.body.summary);
});

test("fulfillment times report exposes averages and per-request timings", async () => {
  const report = await request('/api/reports/fulfillment-times', { headers: { 'x-user-id': 'owner-1' } });
  assert.equal(report.response.status, 200);
  assert.ok(Array.isArray(report.body.requests));
  assert.ok(report.body.averages);
});

test("reports are restricted to oversight roles", async () => {
  const denied = await request('/api/reports/waste', { headers: { 'x-user-id': 'waiter-1' } });
  assert.equal(denied.response.status, 403);
});

test("CSV export returns inventory data with a download header", async () => {
  const response = await fetch(`${baseUrl}/api/reports/export?type=inventory`, { headers: { 'x-user-id': 'owner-1' } });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/csv/);
  assert.match(response.headers.get('content-disposition'), /attachment/);
  const text = await response.text();
  assert.match(text, /name,category/);
  assert.match(text, /Shrimp/);
});

test("CSV export rejects unknown types", async () => {
  const report = await request('/api/reports/export?type=bogus', { headers: { 'x-user-id': 'owner-1' } });
  assert.equal(report.response.status, 400);
});

test("backup can be created, listed, downloaded, and staged for restore", async () => {
  const created = await request('/api/backups', { method: 'POST', headers: { 'x-user-id': 'owner-1' }, body: JSON.stringify({ label: 'test' }) });
  assert.equal(created.response.status, 201);
  assert.match(created.body.backup.name, /^tong-backup-test-/);
  const list = await request('/api/backups', { headers: { 'x-user-id': 'owner-1' } });
  assert.equal(list.response.status, 200);
  assert.ok(list.body.backups.some((b) => b.name === created.body.backup.name));
  const downloaded = await fetch(`${baseUrl}/api/backups/download?name=${encodeURIComponent(created.body.backup.name)}`, { headers: { 'x-user-id': 'manager-1' } });
  assert.equal(downloaded.status, 200);
  assert.equal((await downloaded.arrayBuffer()).byteLength, created.body.backup.size);
  assert.equal((await request('/api/backups/restore', { method: 'POST', headers: { 'x-user-id': 'manager-1' }, body: JSON.stringify({ name: created.body.backup.name }) })).response.status, 403);
  const restored = await request('/api/backups/restore', { method: 'POST', headers: { 'x-user-id': 'owner-1' }, body: JSON.stringify({ name: created.body.backup.name }) });
  assert.equal(restored.response.status, 200);
});

test('all reports work for accountants and reject invalid periods', async () => {
  for (const report of ['waste', 'inventory-turnover', 'supplier-performance', 'cost-tracking', 'fulfillment-times', 'forecast', 'service-cost']) {
    assert.equal((await request(`/api/reports/${report}?period=daily`, { headers: { 'x-user-id': 'accountant-1' } })).response.status, 200, report);
    assert.equal((await request(`/api/reports/${report}`, { headers: { 'x-user-id': 'waiter-1' } })).response.status, 403, report);
  }
  assert.equal((await request('/api/reports/waste?period=invalid')).response.status, 400);
  assert.equal((await request('/api/reports/inventory-turnover?period=daily')).body.days, 1);
});

test('waste totals and trend exclude reversals and honor Cebu calendar days', async () => {
  const created = await request('/api/service-logs', { method: 'POST', body: JSON.stringify({ kind: 'LEFTOVER', stockItemId: 5, kilos: 3, decision: 'DISCARD', reason: 'report test' }) });
  const before = (await request('/api/reports/waste?period=daily')).body;
  await request(`/api/custody/${created.body.receipt.id}/undo`, { method: 'POST' });
  const after = (await request('/api/reports/waste?period=daily')).body;
  assert.equal(after.totalWaste, before.totalWaste - 3);
  assert.equal(after.wasteByTime.reduce((sum, row) => sum + row.total_kilos, 0), after.totalWaste);
  const entry = await request('/api/service-logs', { method: 'POST', body: JSON.stringify({ kind: 'LEFTOVER', stockItemId: 5, kilos: 7, decision: 'DISCARD', reason: 'boundary' }) });
  const logId = Number(entry.body.receipt.source_reference.replace('SERVICE-', ''));
  await db.prepare("UPDATE service_logs SET created_at = (date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') - INTERVAL '1 second' WHERE id = ?").run(logId);
  assert.equal((await request('/api/reports/waste?period=daily')).body.totalWaste, after.totalWaste);
  assert.ok((await request('/api/reports/waste?period=weekly')).body.totalWaste >= after.totalWaste + 7);
});

test('turnover and service cost count cooking and exclude undone batches', async () => {
  const before = (await request('/api/reports/inventory-turnover?period=daily')).body.turnover.find((row) => row.id === 5);
  const batch = await request('/api/batches', { method: 'POST', body: JSON.stringify({ stockItemId: 5, rawKilos: 1, cookedKilos: 0.8, service: 'REPORT_TEST' }) });
  assert.equal(batch.response.status, 201);
  const during = (await request('/api/reports/inventory-turnover?period=daily')).body.turnover.find((row) => row.id === 5);
  assert.equal(during.consumed, before.consumed + 1);
  assert.ok((await request('/api/reports/service-cost?period=daily')).body.services.some((row) => row.service === 'REPORT_TEST'));
  assert.equal((await request(`/api/custody/${batch.body.receipt.id}/undo`, { method: 'POST' })).response.status, 200);
  assert.equal((await request('/api/reports/inventory-turnover?period=daily')).body.turnover.find((row) => row.id === 5).consumed, before.consumed);
  assert.ok(!(await request('/api/reports/service-cost?period=daily')).body.services.some((row) => row.service === 'REPORT_TEST'));
});

test('forecast includes zero-activity days and excludes freezer transfers', async () => {
  const get = async () => (await request('/api/reports/forecast?days=14')).body.forecast.find((row) => row.stock_item_id === 5);
  const before = await get();
  await db.prepare('UPDATE stock_items SET on_hand=on_hand+30 WHERE id=5').run();
  const cooked=await request('/api/batches', { method:'POST',body:JSON.stringify({stockItemId:5,rawKilos:14,cookedKilos:14,freezerKilos:0,service:'LUNCH'}) });
  assert.equal(cooked.response.status,201);
  await request('/api/service-logs', { method: 'POST', body: JSON.stringify({ kind: 'FREEZER_OUT', stockItemId: 5, kilos: 14 }) });
  const after = await get();
  assert.equal(after.consumed_kilos - before.consumed_kilos, 14);
  assert.equal(after.avg_weekly_kilos - before.avg_weekly_kilos, 7);
  assert.equal(after.forecast_next_2_weeks - before.forecast_next_2_weeks, 14);
});

test('CSV exports quote multiline text and neutralize spreadsheet formulas', async () => {
  await request('/api/service-logs', { method: 'POST', body: JSON.stringify({ kind: 'LEFTOVER', stockItemId: 5, kilos: 1, decision: 'DISCARD', reason: '=SUM(1,2)\n"note"' }) });
  const response = await fetch(`${baseUrl}/api/reports/export?type=waste&period=daily`, { headers: { 'x-user-id': 'owner-1' } });
  assert.equal(response.status, 200);
  assert.ok((await response.text()).includes('"\'=SUM(1,2)\n""note"""'));
});

test("backup routes are restricted and reject path traversal", async () => {
  assert.equal((await request('/api/backups', { headers: { 'x-user-id': 'waiter-1' } })).response.status, 403);
  const bad = await request('/api/backups/restore', { method: 'POST', headers: { 'x-user-id': 'owner-1' }, body: JSON.stringify({ name: '../evil.db' }) });
  assert.equal(bad.response.status, 400);
  const missing = await request('/api/backups/restore', { method: 'POST', headers: { 'x-user-id': 'owner-1' }, body: JSON.stringify({ name: 'does-not-exist.dump' }) });
  assert.equal(missing.response.status, 404);
});

test('payments filter inclusive Cebu dates before returning five records per page', async () => {
  const purchase = await request('/api/purchases', { method: 'POST', body: JSON.stringify({ items: [{ stockItemId: 1, kilos: 1, estimatedPrice: 100 }] }) });
  assert.equal(purchase.response.status, 201);
  const dates = ['2000-12-31T15:59:59Z', '2000-12-31T16:00:00Z', '2001-01-01T01:00:00Z', '2001-01-01T02:00:00Z', '2001-01-01T03:00:00Z', '2001-01-01T04:00:00Z', '2001-01-01T15:59:59Z', '2001-01-01T16:00:00Z'];
  for (const [index, date] of dates.entries()) {
    await db.prepare("INSERT INTO payments (reference, purchase_request_id, amount, method, status, prepared_by, created_at) VALUES (?, ?, 1, 'CASH', 'APPROVED', 'accountant-1', ?)").run(`DATE-PAY-${index}`, purchase.body.purchase.id, date);
  }
  const first = await request('/api/payments?from=2001-01-01&to=2001-01-01&page=1');
  assert.equal(first.response.status, 200);
  assert.equal(first.body.total, 6);
  assert.equal(first.body.payments.length, 5);
  assert.equal(first.body.totalPages, 2);
  const last = await request('/api/payments?from=2001-01-01&to=2001-01-01&page=2');
  assert.equal(last.body.payments.length, 1);
  const references = [...first.body.payments, ...last.body.payments].map(payment => payment.reference);
  assert.equal(new Set(references).size, 6);
  assert.ok(!references.includes('DATE-PAY-0') && !references.includes('DATE-PAY-7'));
  assert.equal((await request('/api/payments?from=2001-02-30&page=1')).response.status, 400);
});

test('EOD summaries are role scoped and include same-day activity for the selected service', async () => {
  const today = (await db.prepare("SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date AS date").get()).date;
  const waiterEntry = await request('/api/service-logs', { method: 'POST', headers: { 'x-user-id': 'waiter-1' }, body: JSON.stringify({ kind: 'DISPLAY', stockItemId: 5, kilos: 2, service: 'DINNER' }) });
  assert.equal(waiterEntry.response.status, 201);
  const waiterEod = await request(`/api/eod?date=${today}&service=DINNER`, { headers: { 'x-user-id': 'waiter-1' } });
  assert.equal(waiterEod.response.status, 200);
  assert.equal(waiterEod.body.role, 'WAITER');
  assert.ok(waiterEod.body.entries.some(entry => entry.source_reference === waiterEntry.body.receipt.source_reference));
  const emptyLunch = await request(`/api/eod?date=${today}&service=LUNCH`, { headers: { 'x-user-id': 'waiter-1' } });
  assert.equal(emptyLunch.body.entries.some(entry => entry.source_reference === waiterEntry.body.receipt.source_reference), false);
  const accountantEod = await request(`/api/eod?date=${today}&service=ALL`, { headers: { 'x-user-id': 'accountant-1' } });
  assert.equal(accountantEod.response.status, 200);
  assert.ok(Array.isArray(accountantEod.body.entries));
  assert.equal((await request(`/api/eod?date=${today}&service=ALL`, { headers: { 'x-user-id': 'owner-1' } })).response.status, 403);
  assert.equal((await request(`/api/eod?date=${today}&service=ALL`, { headers: { 'x-user-id': 'manager-1' } })).response.status, 403);
  assert.equal((await request(`/api/eod?date=${today}&service=ALL`, { headers: { 'x-user-id': 'waiter-1' } })).response.status, 200);
  const submitted = await request('/api/eod', { method: 'POST', headers: { 'x-user-id': 'waiter-1' }, body: JSON.stringify({ date: today, service: 'DINNER', payload: { clockIn: '15:00', clockOut: '23:00', guestCount: 40, freezerFoodTaken: 'Humba 4kg', refillDishes: 'Sinigang 3kg', spoiledFood: '', wasteNotes: '', handoverNotes: 'Buffet reset' } }) });
  assert.equal(submitted.response.status, 201);
  assert.ok(Array.isArray(submitted.body.report.payload.activity));
  assert.equal(submitted.body.report.payload.freezerFoodTaken, 'Humba 4kg');
  assert.equal(submitted.body.report.payload.refillDishes, 'Sinigang 3kg');
  assert.equal(Object.hasOwn(submitted.body.report.payload, 'guestCount'), false);
  const kitchenSubmitted = await request('/api/eod', { method: 'POST', headers: { 'x-user-id': 'kitchen-1' }, body: JSON.stringify({ date: today, service: 'LUNCH', payload: { spoiledFood: '', freezerFoodTaken: 'Humba 4kg', cookedDishes: 'Sinigang 8kg', reheatedFood: 'Humba 2kg', reheatFor: 'DINNER', wasteNotes: '', handoverNotes: '' } }) });
  assert.equal(kitchenSubmitted.response.status, 201);
  assert.equal(kitchenSubmitted.body.report.payload.reheatedFood, 'Humba 2kg');
  assert.equal(kitchenSubmitted.body.report.payload.reheatFor, 'DINNER');
  const inbox = await request('/api/eod/submissions', { headers: { 'x-user-id': 'manager-1' } });
  assert.ok(inbox.body.reports.some(report => report.id === submitted.body.report.id));
  const correction = await request(`/api/eod/submissions/${submitted.body.report.id}/correction`, { method: 'POST', headers: { 'x-user-id': 'manager-1' }, body: JSON.stringify({ note: 'Please confirm the guest count.' }) });
  assert.equal(correction.response.status, 200);
  assert.equal(correction.body.report.status, 'CORRECTION_REQUESTED');
  const revised = await request('/api/eod', { method: 'POST', headers: { 'x-user-id': 'waiter-1' }, body: JSON.stringify({ date: today, service: 'DINNER', payload: { clockIn: '15:00', clockOut: '23:00', freezerFoodTaken: 'Humba 4kg', refillDishes: 'Sinigang 3kg', spoiledFood: '', wasteNotes: '', handoverNotes: 'Buffet reset' } }) });
  assert.equal(revised.body.report.status, 'RESUBMITTED');
  const reviewed = await request(`/api/eod/submissions/${submitted.body.report.id}/review`, { method: 'POST', headers: { 'x-user-id': 'owner-1' }, body: JSON.stringify({ note: 'Checked against service log.' }) });
  assert.equal(reviewed.body.report.status, 'REVIEWED');
});

test('EOD keeps reversed receipts in history without counting originals or undo receipts', async () => {
  const today = (await db.prepare("SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date AS date").get()).date;
  const headers = { 'x-user-id': 'waiter-1' };
  const eodPath = `/api/eod?date=${today}&service=CATERING`;
  const before = (await request(eodPath, { headers })).body;
  const entry = await request('/api/service-logs', { method: 'POST', headers, body: JSON.stringify({ kind: 'REFILL', stockItemId: 5, kilos: 3, service: 'CATERING' }) });
  assert.equal(entry.response.status, 201);
  assert.equal((await request(eodPath, { headers })).body.totals.kilos, before.totals.kilos + 3);
  const undone = await request(`/api/custody/${entry.body.receipt.id}/undo`, { method: 'POST', headers });
  assert.equal(undone.response.status, 200);
  const after = (await request(eodPath, { headers })).body;
  assert.equal(after.totals.kilos, before.totals.kilos);
  assert.equal(after.entries.find(row => row.id === entry.body.receipt.id).reversed, true);
  assert.equal(after.entries.find(row => row.id === undone.body.receipt.id).correction_of, entry.body.receipt.id);
  assert.equal(after.totals.reversed, before.totals.reversed + 1);
  const submitted = await request('/api/eod', { method: 'POST', headers, body: JSON.stringify({ date: today, service: 'CATERING', payload: { clockIn: '23:59', clockOut: '00:00' } }) });
  assert.equal(submitted.response.status, 201);
  const activity = submitted.body.report.payload.activity;
  assert.equal(activity.find(row => row.reference === entry.body.receipt.receipt_number).reversed, true);
  assert.equal(activity.find(row => row.reference === undone.body.receipt.receipt_number).correction_of, entry.body.receipt.id);
});

test('EOD rejects impossible attendance and invalid dates before saving reports', async () => {
  const headers = { 'x-user-id': 'waiter-1' };
  const countBefore = (await db.prepare('SELECT COUNT(*) AS count FROM eod_reports').get()).count;
  for (const field of ['clockIn', 'clockOut']) {
    for (const value of ['24:00', '12:60', '99:99', '8:00', '', null, 800]) {
      const payload = { clockIn: '08:00', clockOut: '17:00', [field]: value };
      const result = await request('/api/eod', { method: 'POST', headers, body: JSON.stringify({ date: '2026-11-01', service: 'ALL', payload }) });
      assert.equal(result.response.status, 400, `${field}: ${value}`);
      assert.match(result.body.error, /attendance times/);
    }
  }
  for (const date of ['0000-01-01', '2026-02-30', '', null, ['2026-11-01']]) {
    const result = await request('/api/eod', { method: 'POST', headers, body: JSON.stringify({ date, service: 'ALL', payload: { clockIn: '08:00', clockOut: '17:00' } }) });
    assert.equal(result.response.status, 400);
  }
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM eod_reports').get()).count, countBefore);
});

test('accountant EOD only requires totals for selected payment methods', async () => {
  const today = (await db.prepare("SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date AS date").get()).date;
  const missingCashTotal = await request('/api/eod', { method: 'POST', headers: { 'x-user-id': 'accountant-1' }, body: JSON.stringify({ date: today, service: 'ALL', payload: { paymentMethods: 'CASH,BANK', activePaymentMethod: 'CASH', cashCount: '', bankTotal: 1250, variance: 0 } }) });
  assert.equal(missingCashTotal.response.status, 400);
  assert.match(missingCashTotal.body.error, /cash total/i);
  const otherOnly = await request('/api/eod', { method: 'POST', headers: { 'x-user-id': 'accountant-1' }, body: JSON.stringify({ date: today, service: 'ALL', payload: { paymentMethods: 'OTHER', activePaymentMethod: 'OTHER', otherTotal: 1250, variance: -2 } }) });
  assert.ok([201, 409].includes(otherOnly.response.status));
  if (otherOnly.response.status === 201) assert.equal(otherOnly.body.report.payload.otherTotal, 1250);
});

test('prepared menu stays out of raw inventory and cooking links the dish to its raw input', async () => {
  const bootstrap = (await request('/api/bootstrap')).body;
  assert.equal(bootstrap.dishes.length, 20);
  assert.ok(bootstrap.dishes.some(dish => dish.name === 'Pork Humba'));
  assert.ok(bootstrap.items.every(item => item.itemType === 'RAW'));
  assert.ok(!bootstrap.items.some(item => item.name === 'Pork Humba'));
  const raw = await request('/api/inventory/manage', { method: 'POST', body: JSON.stringify({ action: 'add', name: 'Raw pork input', category: 'raw food', unit: 'kg', onHand: 10, reorderPoint: 0, usualPrice: 10, reason: 'Opening stock' }) });
  const dish = bootstrap.dishes.find(dish => dish.name === 'Pork Humba');
  const cooked = await request('/api/batches', { method: 'POST', headers: { 'x-user-id': 'kitchen-1' }, body: JSON.stringify({ stockItemId: raw.body.item.id, dishId: dish.id, rawKilos: 3, cookedKilos: 2, freezerKilos: 1, service: 'LUNCH' }) });
  assert.equal(cooked.response.status, 201);
  assert.equal(cooked.body.batch.dish_id, dish.id);
  const inventory = (await request('/api/inventory')).body.items.find(item => item.id === raw.body.item.id);
  assert.equal(inventory.onHand, 7);
  assert.equal(inventory.freezer, 0);
  const batches = (await request('/api/cooked-batches')).body.batches;
  assert.equal(batches.find(batch => batch.id === cooked.body.batch.id).name, 'Pork Humba');
  const undo = await request(`/api/custody/${cooked.body.receipt.id}/undo`, { method: 'POST', headers: { 'x-user-id': 'kitchen-1' } });
  assert.equal(undo.response.status, 200);
  assert.equal((await request('/api/inventory')).body.items.find(item => item.id === raw.body.item.id).onHand, 10);
  const delivery = await request('/api/deliveries', { method: 'POST', body: JSON.stringify({ items: [{ stockItemId: dish.id, kilos: 1 }] }) });
  assert.equal(delivery.response.status, 400);
});


test('partial delivery bills accepted quantities, retains the order, and reopens payment for replacements',async()=>{
  const post=(url,body,user)=>request(url,{method:'POST',headers:{'x-user-id':user},body:JSON.stringify(body)});
  const created=await post('/api/purchases',{supplierId:1,items:[{stockItemId:1,kilos:5,estimatedPrice:100}]},'accountant-1');
  const po=created.body.purchase.id;
  assert.equal((await post(`/api/purchases/${po}/approve`,{},'manager-1')).response.status,200);
  const delivery=await post('/api/deliveries',{purchaseRequestId:po,supplierName:'Test supplier',items:[{stockItemId:1,kilos:5,acceptedKilos:3,rejectedKilos:2}]},'kitchen-1');
  assert.equal(delivery.response.status,201);
  let purchase=(await request('/api/purchases?status=PENDING_PAYMENT')).body.purchases.find(p=>p.id===po);
  assert.equal(purchase.items[0].orderedQuantity,5);assert.equal(purchase.items[0].quantity,3);assert.equal(purchase.effective_total_estimate,300);
  const prices=[{invoice_id:po,purchase_item_id:purchase.items[0].id,original_price:100,actual_paid_price:100,reason_for_change:null}];
  const pay=amount=>post('/api/payments/batch',{purchaseRequestIds:[po],method:'BANK',paid_amount:amount,priceAdjustments:prices},'accountant-1');
  assert.equal((await pay(500)).response.status,409);
  assert.equal((await post('/api/payments',{purchaseRequestId:po,amount:500,method:'BANK'},'accountant-1')).response.status,409);
  const payment=await pay(300);assert.equal(payment.response.status,201);
  const pid=payment.body.payments[0].id;
  await post(`/api/payments/${pid}/approve`,{},'manager-1');
  assert.equal((await post(`/api/payments/${pid}/release`,{},'accountant-1')).response.status,200);
  const invoiceLines=await db.prepare('SELECT quantity FROM purchase_invoice_items WHERE purchase_request_id=?').all(po);
  assert.equal(invoiceLines[0].quantity,3);
  const history=(await request('/api/payments')).body.payments.find(p=>p.purchase_request_id===po);
  assert.equal(history.remaining_balance,0);
  const replacement=await post('/api/deliveries',{purchaseRequestId:po,supplierName:'Test supplier',items:[{stockItemId:1,kilos:2,acceptedKilos:2,rejectedKilos:0}]},'kitchen-1');
  assert.equal(replacement.response.status,201);
  purchase=(await request('/api/purchases?status=PENDING_PAYMENT')).body.purchases.find(p=>p.id===po);
  assert.equal(purchase.status,'PARTIAL');assert.equal(purchase.items[0].quantity,5);assert.equal(purchase.effective_total_estimate,500);
});


test('release rechecks changed delivery quantities and preserves an unreleased payment',async()=>{
  const post=(url,body,user)=>request(url,{method:'POST',headers:{'x-user-id':user},body:JSON.stringify(body)});
  const created=await post('/api/purchases',{supplierId:1,items:[{stockItemId:1,kilos:5,estimatedPrice:100}]},'accountant-1');
  const po=created.body.purchase.id;
  await post(`/api/purchases/${po}/approve`,{},'manager-1');
  const prepared=await post('/api/payments',{purchaseRequestId:po,amount:500,method:'BANK'},'accountant-1');
  assert.equal(prepared.response.status,201);
  const pid=prepared.body.payment.id;
  await post('/api/deliveries',{purchaseRequestId:po,supplierName:'Test supplier',items:[{stockItemId:1,kilos:5,acceptedKilos:3,rejectedKilos:2}]},'kitchen-1');
  assert.equal((await post(`/api/payments/${pid}/release`,{},'accountant-1')).response.status,409);
  assert.equal((await db.prepare('SELECT status FROM payments WHERE id=?').get(pid)).status,'APPROVED');
});


test('non-food requests, purchases and receiving automatically use Puregold',async()=>{
  const post=(url,body,user)=>request(url,{method:'POST',headers:{'x-user-id':user},body:JSON.stringify(body)});
  const stock=await db.prepare("INSERT INTO stock_items(name,category,unit,item_type,usual_price) VALUES ('Zonrox','grocery (food & non-food)','bottle','RAW',50) RETURNING id").get();
  const requested=await post('/api/requests',{service:'LUNCH',items:[{stockItemId:stock.id,kilos:2,unitPrice:50}]},'owner-1');
  assert.equal(requested.response.status,201);
  assert.equal((await post(`/api/requests/${requested.body.request.id}/approve`,{},'owner-1')).response.status,200);
  const linked=await db.prepare('SELECT p.id,s.name FROM purchase_requests p JOIN suppliers s ON s.id=p.supplier_id WHERE p.request_id=?').get(requested.body.request.id);
  assert.equal(linked.name,'Puregold');
  const direct=await post('/api/purchases',{supplierId:1,items:[{stockItemId:stock.id,kilos:1,estimatedPrice:50}]},'accountant-1');
  assert.equal(direct.response.status,201);
  const supplier=await db.prepare('SELECT name FROM suppliers WHERE id=?').get(direct.body.purchase.supplier_id);
  assert.equal(supplier.name,'Puregold');
  const received=await post('/api/deliveries',{purchaseRequestId:linked.id,supplierName:'Pasil Seafood Market',items:[{stockItemId:stock.id,kilos:2,acceptedKilos:2}]},'kitchen-1');
  assert.equal(received.response.status,201);assert.equal(received.body.delivery.supplier_name,'Puregold');
  const manual=await post('/api/deliveries',{supplierName:'Pasil Seafood Market',items:[{stockItemId:stock.id,kilos:1,acceptedKilos:1}]},'kitchen-1');
  assert.equal(manual.response.status,201);assert.equal(manual.body.delivery.supplier_name,'Puregold');
});
