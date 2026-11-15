const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createTestDatabase } = require('./helpers/postgres');
let db, server, cleanup, base;

before(async () => {
  cleanup = await createTestDatabase();
  db = require('../src/db').db;
  await require('../src/database/migrate').ready;
  server = require('../src/server').server;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (db) await db.close();
  if (cleanup) await cleanup();
});

async function request(path, actor = 'owner-1', body, key) {
  const response = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'x-user-id': actor,
      'content-type': 'application/json',
      ...(key ? { 'idempotency-key': key } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, body: await response.json() };
}

test('kitchen supply flow moves stock through storeroom and kitchen with an audit history', async () => {
  const stockBefore = await db.prepare('SELECT on_hand FROM stock_items WHERE id = 1').get();
  const list = await request('/api/kitchen-supplies', 'kitchen-1');
  assert.equal(list.status, 200);
  const dishLiquid = list.body.items.find(item => item.name === 'Dish liquid');
  assert.ok(dishLiquid);
  assert.equal(dishLiquid.unit, 'bottle');
  assert.equal(dishLiquid.storeroomOnHand, 0);
  assert.equal(dishLiquid.kitchenOnHand, 0);

  const restock = await request('/api/kitchen-supplies/manage', 'manager-1', {
    action: 'RECEIVE', itemId: dishLiquid.id, quantity: 8, note: 'Invoice received'
  }, 'kitchen-supply-restock-once');
  assert.equal(restock.status, 200);
  const replay = await request('/api/kitchen-supplies/manage', 'manager-1', {
    action: 'RECEIVE', itemId: dishLiquid.id, quantity: 8, note: 'Invoice received'
  }, 'kitchen-supply-restock-once');
  assert.equal(replay.body.movementId, restock.body.movementId);

  const issued = await request('/api/kitchen-supplies/manage', 'kitchen-1', {
    action: 'ISSUE', itemId: dishLiquid.id, quantity: 3
  });
  assert.equal(issued.status, 200);
  const returned = await request('/api/kitchen-supplies/manage', 'kitchen-1', {
    action: 'RETURN', itemId: dishLiquid.id, quantity: 1
  });
  assert.equal(returned.status, 200);
  await request('/api/kitchen-supplies/manage', 'kitchen-1', {
    action: 'USE', itemId: dishLiquid.id, quantity: 1.5
  });
  await request('/api/kitchen-supplies/manage', 'kitchen-1', {
    action: 'WASTE', itemId: dishLiquid.id, quantity: 0.5, note: 'Bottle leaked'
  });

  const after = await request('/api/kitchen-supplies', 'kitchen-1');
  const current = after.body.items.find(item => item.id === dishLiquid.id);
  assert.equal(current.storeroomOnHand, 6);
  assert.equal(current.kitchenOnHand, 0);
  assert.deepEqual(after.body.movements.slice(0, 5).map(item => item.action), ['WASTE', 'USE', 'RETURN', 'ISSUE', 'RECEIVE']);
  assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id = 1').get()).on_hand, stockBefore.on_hand);
});

test('invalid balances and unauthorized supply changes are rejected without ledger entries', async () => {
  const supply = (await request('/api/kitchen-supplies')).body.items.find(item => item.name === 'Uling');
  const before = (await db.prepare('SELECT count(*) AS count FROM kitchen_supply_movements WHERE supply_item_id = ?').get(supply.id)).count;

  assert.equal((await request('/api/kitchen-supplies/manage', 'kitchen-1', {
    action: 'RECEIVE', itemId: supply.id, quantity: 1, note: 'Not allowed'
  })).status, 403);
  assert.equal((await request('/api/kitchen-supplies/manage', 'kitchen-1', {
    action: 'ISSUE', itemId: supply.id, quantity: 1
  })).status, 409);
  assert.equal((await request('/api/kitchen-supplies/manage', 'manager-1', {
    action: 'RECEIVE', itemId: supply.id, quantity: 2, note: 'Restock'
  })).status, 200);
  assert.equal((await request('/api/kitchen-supplies/manage', 'kitchen-1', {
    action: 'RETURN', itemId: supply.id, quantity: 1
  })).status, 409);
  assert.equal((await request('/api/kitchen-supplies/manage', 'manager-1', {
    action: 'WASTE', itemId: supply.id, quantity: 1, note: ''
  })).status, 400);
  assert.equal((await request('/api/kitchen-supplies/manage', 'kitchen-1', {
    action: 'ISSUE', itemId: supply.id, quantity: 0.0001
  })).status, 400);
  assert.equal((await request('/api/kitchen-supplies/manage', 'kitchen-1', {
    action: 'ADD', name: 'Forbidden supply', category: 'OTHER', unit: 'pack', usualPrice: 1
  })).status, 403);
  const after = (await db.prepare('SELECT count(*) AS count FROM kitchen_supply_movements WHERE supply_item_id = ?').get(supply.id)).count;
  assert.equal(after, before + 1);
});

test('Managers can add custom supplies with zero opening stock, while duplicates are blocked', async () => {
  const body = { action: 'ADD', name: 'Custom supply bags', category: 'PACKAGING', unit: 'pack', usualPrice: 0, reorderPoint: 2 };
  const added = await request('/api/kitchen-supplies/manage', 'manager-1', body);
  assert.equal(added.status, 200);
  assert.equal(added.body.item.storeroomOnHand, 0);
  assert.equal(added.body.item.kitchenOnHand, 0);
  assert.equal((await request('/api/kitchen-supplies/manage', 'owner-1', { ...body, name: ' custom SUPPLY bags ' })).status, 409);
  assert.equal((await request('/api/kitchen-supplies/manage', 'owner-1', { ...body, name: 'Shrimp' })).status, 409);
  assert.equal((await request('/api/kitchen-supplies/manage', 'owner-1', { ...body, name: 'Water' })).status, 400);
  assert.equal((await request('/api/kitchen-supplies', 'accountant-1')).status, 403);
});

test('concurrent kitchen issues cannot overdraw the storeroom', async () => {
  const added = await request('/api/kitchen-supplies/manage', 'manager-1', {
    action: 'ADD', name: 'Concurrency supply', category: 'OTHER', unit: 'pack', usualPrice: 1
  });
  const itemId = added.body.item.id;
  await request('/api/kitchen-supplies/manage', 'manager-1', {
    action: 'RECEIVE', itemId, quantity: 3, note: 'Opening count'
  });
  const issues = await Promise.all([
    request('/api/kitchen-supplies/manage', 'kitchen-1', { action: 'ISSUE', itemId, quantity: 2 }),
    request('/api/kitchen-supplies/manage', 'kitchen-1', { action: 'ISSUE', itemId, quantity: 2 })
  ]);
  assert.deepEqual(issues.map(result => result.status).sort(), [200, 409]);
  const item = (await request('/api/kitchen-supplies')).body.items.find(row => row.id === itemId);
  assert.equal(item.storeroomOnHand, 1);
  assert.equal(item.kitchenOnHand, 2);
});
