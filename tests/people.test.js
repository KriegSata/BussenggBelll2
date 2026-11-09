const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createTestDatabase } = require('./helpers/postgres');
let server, db, cleanup, base;
before(async () => {
  cleanup = await createTestDatabase();
  const database = require('../src/db');
  db = database.db;
  await database.ready;
  server = require('../src/server').server;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (db) await db.close();
  if (cleanup) await cleanup();
});
async function request(actor, body, key) {
  const response = await fetch(`${base}/api/people`, { method: body ? 'POST' : 'GET', headers: { 'x-user-id': actor, 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, body: await response.json() };
}
test('Owner can create, view, update access and delete a person without creating a station identity', async () => {
  const before = await db.prepare('SELECT count(*) AS count FROM users').get();
  const added = await request('owner-1', { action: 'add', fullName: '  Maria   Cruz ', username: 'MARIA.CRUZ', role: 'KITCHEN' }, 'person-add-1');
  assert.equal(added.status, 201);
  assert.equal(added.body.person.fullName, 'Maria Cruz');
  assert.equal(added.body.person.username, 'maria.cruz');
  assert.ok(!('status' in added.body.person) && !('password' in added.body.person));
  const replay = await request('owner-1', { action: 'add', fullName: '  Maria   Cruz ', username: 'MARIA.CRUZ', role: 'KITCHEN' }, 'person-add-1');
  assert.equal(replay.body.person.id, added.body.person.id);
  const list = await request('owner-1');
  assert.ok(list.body.roles.includes('OWNER'));
  assert.equal(list.body.people.find(p => p.id === added.body.person.id).canManage, true);
  const edited = await request('owner-1', { action: 'edit', id: added.body.person.id, fullName: 'Maria Cruz', username: 'maria.cruz', role: 'MANAGER' });
  assert.equal(edited.body.person.role, 'MANAGER');
  assert.equal((await request('owner-1', { action: 'delete', id: added.body.person.id })).status, 200);
  assert.equal((await request('owner-1', { action: 'delete', id: added.body.person.id })).status, 404);
  assert.equal((await db.prepare('SELECT count(*) AS count FROM users').get()).count, before.count);
});
test('Manager can manage staff but cannot create, edit, delete or assign elevated accounts', async () => {
  const manager = await request('owner-1', { action: 'add', fullName: 'Supervisor', username: 'supervisor', role: 'MANAGER' });
  const owner = await request('owner-1', { action: 'add', fullName: 'Business Owner', username: 'business.owner', role: 'OWNER' });
  for (const person of [manager.body.person, owner.body.person]) {
    assert.equal((await request('manager-1', { action: 'edit', id: person.id, fullName: 'Changed', username: 'changed', role: 'WAITER' })).status, 403);
    assert.equal((await request('manager-1', { action: 'delete', id: person.id })).status, 403);
  }
  for (const role of ['OWNER', 'MANAGER']) assert.equal((await request('manager-1', { action: 'add', fullName: 'Elevated', username: 'elevated.' + role.toLowerCase(), role })).status, 403);
  const added = await request('manager-1', { action: 'add', fullName: 'Staff Member', username: 'staff.member', role: 'WAITER' });
  assert.equal(added.status, 201);
  assert.equal((await request('manager-1', { action: 'edit', id: added.body.person.id, fullName: 'Staff Member', username: 'staff.member', role: 'OWNER' })).status, 403);
  const edited = await request('manager-1', { action: 'edit', id: added.body.person.id, fullName: 'Staff Updated', username: 'staff.member', role: 'ACCOUNTANT' });
  assert.equal(edited.body.person.role, 'ACCOUNTANT');
  const list = await request('manager-1');
  assert.deepEqual(list.body.roles, ['ACCOUNTANT', 'KITCHEN', 'WAITER']);
  assert.equal(list.body.people.find(p => p.id === manager.body.person.id).canManage, false);
  assert.equal((await request('manager-1', { action: 'delete', id: added.body.person.id })).status, 200);
});
test('duplicate usernames, invalid data and non-supervisor requests are rejected', async () => {
  const original = { action: 'add', fullName: 'Test Person', username: 'unique.name', role: 'KITCHEN' };
  assert.equal((await request('owner-1', original)).status, 201);
  assert.equal((await request('owner-1', { ...original, username: 'UNIQUE.NAME' })).status, 409);
  for (const patch of [{ fullName: '' }, { fullName: 'x'.repeat(121) }, { username: 'x' }, { username: 'bad name' }, { role: 'SUPERUSER' }]) assert.equal((await request('owner-1', { ...original, ...patch })).status, 400);
  for (const actor of ['kitchen-1', 'waiter-1', 'accountant-1']) {
    assert.equal((await request(actor)).status, 403);
    assert.equal((await request(actor, original)).status, 403);
  }
  assert.equal((await request('not-a-station')).status, 401);
  assert.equal((await request('owner-1', { action: 'delete', id: 'invalid' })).status, 400);
  const audits = await db.prepare("SELECT action FROM audit_log WHERE entity_type = 'people_account'").all();
  for (const action of ['PERSON_ADDED', 'PERSON_UPDATED', 'PERSON_DELETED']) assert.ok(audits.some(a => a.action === action));
});
