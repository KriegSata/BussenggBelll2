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
async function request(path, actor = 'owner-1', body, key) {
  const response = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'x-user-id': actor, 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, body: await response.json() };
}
const food = (name, extra = {}) => ({ action: 'add', name, kind: 'Bilao', unit: 'bilao', usualPrice: 750, onHand: 0, reorderPoint: 1, ...extra });
test('Owner and Manager manage Bilao and other kinds, display preferences, prices and ordering', async () => {
  const first = await request('/api/takeout/manage', 'owner-1', food('Seafood Bilao'));
  assert.equal(first.status, 200);
  const second = await request('/api/takeout/manage', 'manager-1', food('Party Pasta', { kind: 'Party tray', unit: 'tray', usualPrice: 400 }));
  assert.equal(second.status, 200);
  const id = first.body.item.id;
  const edit = await request('/api/takeout/manage', 'manager-1', { ...food('Seafood Bilao', { usualPrice: 800 }), action: 'edit', id, expectedOnHand: 0 });
  assert.equal(edit.body.item.usualPrice, 800);
  assert.equal((await request('/api/takeout/manage', 'owner-1', food('SEAFOOD BILAO'))).status, 409);
  await request('/api/takeout/manage', 'owner-1', { action: 'hide', id });
  assert.ok(!(await request('/api/takeout', 'marketing-1')).body.items.some(item => item.id === id));
  assert.ok((await request('/api/takeout?kitchen=1', 'kitchen-1')).body.items.some(item => item.id === id));
  await request('/api/takeout/manage', 'owner-1', { action: 'show', id });
  await request('/api/takeout/manage', 'manager-1', { action: 'move', id: second.body.item.id, targetId: id, position: 'before' });
  const list = (await request('/api/takeout?manage=1')).body.items;
  assert.ok(list.findIndex(item => item.id === second.body.item.id) < list.findIndex(item => item.id === id));
  await request('/api/takeout/manage', 'owner-1', { action: 'remove', id });
  assert.ok(!(await request('/api/takeout', 'marketing-1')).body.items.some(item => item.id === id));
  assert.ok((await request('/api/takeout?manage=1')).body.items.some(item => item.id === id && item.removed));
  await request('/api/takeout/manage', 'owner-1', { action: 'restore', id });
  assert.ok((await request('/api/takeout', 'marketing-1')).body.items.some(item => item.id === id));
});
test('separate takeout preparation consumes raw stock once; serving reduces ready food without another raw deduction', async () => {
  const id = (await request('/api/takeout/manage', 'owner-1', food('Cooking Test Bilao'))).body.item.id;
  const before = await db.prepare('SELECT on_hand FROM stock_items WHERE id=1').get();
  const body = { action: 'PREPARE', itemId: id, quantity: 5, rawStockItemId: 1, rawKilos: 2 };
  const prepared = await request('/api/takeout/record', 'kitchen-1', body, 'takeout-preparation-once');
  assert.equal(prepared.status, 200);
  assert.equal(prepared.body.item.onHand, 5);
  assert.equal(prepared.body.receipt.source_type, 'TAKEOUT');
  assert.equal(JSON.parse(prepared.body.receipt.items_json)[0].unit, 'bilao');
  const replay = await request('/api/takeout/record', 'kitchen-1', body, 'takeout-preparation-once');
  assert.equal(replay.body.receipt.id, prepared.body.receipt.id);
  assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id=1').get()).on_hand, before.on_hand - 2);
  const turnover = await request('/api/reports/inventory-turnover?period=daily');
  assert.equal(turnover.body.turnover.find(item => item.id === 1).consumed, 2);
  const served = await request('/api/takeout/record', 'kitchen-1', { action: 'SERVE', cookedKilos: 1.5, itemId: id, quantity: 3 });
  assert.equal(served.body.item.onHand, 2);
  assert.equal(served.body.receipt.kilos, 1.5);
  assert.equal((await db.prepare("SELECT cooked_kilos FROM takeout_movements WHERE takeout_item_id=? AND action='SERVE'").get(id)).cooked_kilos, 1.5);
  const totals = await request('/api/reports/summary?period=daily');
  assert.equal(totals.body.current.kilos_out, 1.5);
  assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id=1').get()).on_hand, before.on_hand - 2);
  assert.equal((await request('/api/takeout/record', 'kitchen-1', { action: 'SERVE', cookedKilos: 1.5, itemId: id, quantity: 3 })).status, 409);
  assert.equal((await request('/api/takeout/manage', 'owner-1', { action: 'remove', id })).status, 409);
  const race = await Promise.all([request('/api/takeout/record', 'kitchen-1', { action: 'SERVE', cookedKilos: 1.5, itemId: id, quantity: 2 }), request('/api/takeout/record', 'manager-1', { action: 'SERVE', cookedKilos: 1.5, itemId: id, quantity: 2 })]);
  assert.deepEqual(race.map(result => result.status).sort(), [200, 409]);
  assert.equal((await db.prepare('SELECT on_hand FROM takeout_items WHERE id=?').get(id)).on_hand, 0);
  const activity = await request('/api/custody', 'owner-1');
  assert.ok(activity.body.receipts.some(receipt => receipt.source_type === 'TAKEOUT' && receipt.service === 'TAKEOUT'));
});
test('bad preparation, fractional servings and stale edits leave balances and history unchanged', async () => {
  const id = (await request('/api/takeout/manage', 'owner-1', food('Validation Food'))).body.item.id;
  const before = await db.prepare('SELECT on_hand FROM stock_items WHERE id=1').get();
  for (const patch of [{ quantity: 0 }, { quantity: 1.5 }, { rawKilos: -1 }, { rawKilos: 999999 }, { rawStockItemId: 99999 }]) {
    const result = await request('/api/takeout/record', 'kitchen-1', { action: 'PREPARE', itemId: id, quantity: 1, rawStockItemId: 1, rawKilos: 1, ...patch });
    assert.ok([400, 409].includes(result.status));
  }
  assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id=1').get()).on_hand, before.on_hand);
  assert.equal((await db.prepare('SELECT count(*) AS count FROM takeout_movements WHERE takeout_item_id=?').get(id)).count, 0);
  const updated = await request('/api/takeout/manage', 'owner-1', { ...food('Validation Food', { onHand: 3, reason: 'Opening count' }), action: 'edit', id, expectedOnHand: 0 });
  assert.equal(updated.body.item.onHand, 3);
  for (const cookedKilos of [undefined, '', 0, -1, 'not a weight', true]) {
    assert.equal((await request('/api/takeout/record', 'kitchen-1', { action: 'SERVE', itemId: id, quantity: 1, cookedKilos })).status, 400);
  }
  assert.equal((await db.prepare('SELECT on_hand FROM takeout_items WHERE id=?').get(id)).on_hand, 3);
  const stale = await request('/api/takeout/manage', 'owner-1', { ...food('Validation Food', { onHand: 1, reason: 'Stale count' }), action: 'edit', id, expectedOnHand: 0 });
  assert.equal(stale.status, 409);
  assert.equal((await db.prepare('SELECT on_hand FROM takeout_items WHERE id=?').get(id)).on_hand, 3);
});
test('Online Marketing can read visible takeout only, and can be assigned as a staff role', async () => {
  assert.equal((await request('/api/takeout', 'marketing-1')).status, 200);
  const bootstrap = await request('/api/bootstrap', 'marketing-1');
  assert.deepEqual(bootstrap.body.items, []);
  assert.deepEqual(bootstrap.body.suppliers, []);
  for (const path of ['/api/inventory', '/api/dashboard', '/api/custody', '/api/people', '/api/takeout?manage=1', '/api/takeout?kitchen=1']) assert.equal((await request(path, 'marketing-1')).status, 403);
  for (const actor of ['marketing-1', 'waiter-1', 'accountant-1']) {
    assert.equal((await request('/api/takeout/manage', actor, food('Forbidden ' + actor))).status, 403);
    assert.equal((await request('/api/takeout/record', actor, { action: 'SERVE', cookedKilos: 1.5, itemId: 1, quantity: 1 })).status, 403);
  }
  assert.equal((await request('/api/takeout/manage', 'kitchen-1', food('Kitchen forbidden'))).status, 403);
  const person = await request('/api/people', 'manager-1', { action: 'add', fullName: 'Marketing Person', username: 'marketing.person', password: 'Test-only-marketing-password!', role: 'ONLINE_MARKETING' });
  assert.equal(person.status, 201);
  assert.equal(person.body.person.role, 'ONLINE_MARKETING');
});
