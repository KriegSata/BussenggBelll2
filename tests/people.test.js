const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createTestDatabase } = require('./helpers/postgres');
let server, db, cleanup, base;
before(async () => {
  cleanup = await createTestDatabase();
  const database = require('../src/db');
  db = database.db;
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
async function request(actor, body, key) {
  const response = await fetch(`${base}/api/people`, { method: body ? 'POST' : 'GET', headers: { 'x-user-id': actor, 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }, ...(body ? { body: JSON.stringify(body.action === 'add' ? { password: 'Test-only-password-2026!', ...body } : body) } : {}) });
  return { status: response.status, body: await response.json() };
}
test('Owner can create, view, update access and delete a person without creating a station identity', async () => {
  const before = await db.prepare('SELECT count(*) AS count FROM users').get();
  const added = await request('owner-1', { action: 'add', fullName: '  Maria   Cruz ', username: 'MARIA.CRUZ', role: 'KITCHEN' }, 'person-add-1');
  assert.equal(added.status, 201);
  assert.equal(added.body.person.fullName, 'Maria Cruz');
  assert.equal(added.body.person.username, 'maria.cruz');
  assert.match(added.body.person.userId, /^USR-\d+$/);
  assert.ok(!JSON.stringify(added.body).includes('password_hash'));
  const stored = await db.prepare('SELECT user_id, password_hash FROM people_accounts WHERE id = ?').get(added.body.person.id);
  assert.equal(stored.user_id, added.body.person.userId);
  assert.match(stored.password_hash, /^scrypt\$/);
  assert.ok(!stored.password_hash.includes('Test-only-password-2026!'));
  assert.ok(!('status' in added.body.person) && !('password' in added.body.person));
  const replay = await request('owner-1', { action: 'add', fullName: '  Maria   Cruz ', username: 'MARIA.CRUZ', role: 'KITCHEN' }, 'person-add-1');
  assert.equal(replay.body.person.id, added.body.person.id);
  const list = await request('owner-1');
  assert.ok(list.body.roles.includes('OWNER'));
  assert.equal(list.body.people.find(p => p.id === added.body.person.id).canManage, true);
  const edited = await request('owner-1', { action: 'edit', id: added.body.person.id, fullName: 'Maria Cruz', username: 'maria.cruz', role: 'MANAGER' });
  assert.equal(edited.body.person.role, 'MANAGER');
  assert.equal(edited.body.person.userId, added.body.person.userId);
  assert.equal((await db.prepare('SELECT password_hash FROM people_accounts WHERE id = ?').get(added.body.person.id)).password_hash, stored.password_hash);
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
  assert.deepEqual(list.body.roles, ['ACCOUNTANT', 'KITCHEN', 'WAITER', 'ONLINE_MARKETING']);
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


test('password changes preserve userID and never leak secrets into API responses, audit or retry records', async () => {
  const crypto = require('node:crypto');
  const { promisify } = require('node:util');
  const added = await request('owner-1', { action: 'add', fullName: 'Password Test', username: 'password.test', role: 'WAITER', password: 'Original-test-password!', userId: 'spoofed' }, 'password-create-test');
  assert.equal(added.status, 201);
  assert.match(added.body.person.userId, /^USR-\d+$/);
  const id = added.body.person.id;
  const original = (await db.prepare('SELECT password_hash FROM people_accounts WHERE id = ?').get(id)).password_hash;
  const edited = await request('owner-1', { action: 'edit', id, fullName: 'Renamed Person', username: 'password.renamed', role: 'KITCHEN', password: 'Changed-test-password!' }, 'password-update-test');
  assert.equal(edited.status, 200);
  assert.equal(edited.body.person.userId, added.body.person.userId);
  const current = (await db.prepare('SELECT password_hash FROM people_accounts WHERE id = ?').get(id)).password_hash;
  assert.notEqual(current, original);
  const [algorithm, salt, hash] = current.split('$');
  assert.equal(algorithm, 'scrypt');
  assert.equal((await promisify(crypto.scrypt)('Changed-test-password!', salt, 64)).toString('hex'), hash);
  const blank = await request('owner-1', { action: 'edit', id, fullName: 'Renamed Person', username: 'password.renamed', role: 'KITCHEN', password: '' });
  assert.equal(blank.status, 200);
  assert.equal((await db.prepare('SELECT password_hash FROM people_accounts WHERE id = ?').get(id)).password_hash, current);
  for (const password of ['', 'short', 'x'.repeat(129), 1234]) assert.equal((await request('owner-1', { action: 'add', fullName: 'Invalid', username: 'invalid.password', role: 'WAITER', password })).status, 400);
  const saved = await db.prepare("SELECT fingerprint, response FROM saved_submissions WHERE key IN ('password-create-test','password-update-test')").all();
  const audits = await db.prepare("SELECT details_json FROM audit_log WHERE entity_type = 'people_account' AND entity_id = ?").all(String(id));
  for (const text of [JSON.stringify(saved), JSON.stringify(audits), JSON.stringify((await request('owner-1')).body)]) {
    assert.ok(!text.includes('Original-test-password!') && !text.includes('Changed-test-password!') && !text.includes(current));
  }
  for (const savedSubmission of saved) assert.match(savedSubmission.fingerprint, /^[a-f0-9]{64}$/);
});

test('Recent activity exposes generated userIDs and names without account credentials', async () => {
  const added = await request('owner-1', { action: 'add', fullName: 'Activity Reference', username: 'activity.reference', role: 'WAITER' });
  const response = await fetch(`${base}/api/custody`, { headers: { 'x-user-id': 'owner-1' } });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.people.find(person => person.id === added.body.person.userId), { id: added.body.person.userId, name: 'Activity Reference', role: 'WAITER' });
  assert.ok(!JSON.stringify(body.people).includes('password'));
});
