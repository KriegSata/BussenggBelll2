const { test } = require('node:test');
const assert = require('node:assert/strict');
const auth = require('../src/auth');
test('password verification accepts existing scrypt format and rejects invalid credentials', () => {
  const stored = auth.hash('Temporary-password!');
  assert.equal(auth.verify('Temporary-password!', stored), true);
  assert.equal(auth.verify('wrong', stored), false);
  for (const value of [null, '', 'plaintext', 'scrypt$salt$invalid']) assert.equal(auth.verify('anything', value), false);
  assert.notEqual(auth.hash('Temporary-password!'), stored);
});
test('station headers cannot authenticate without a session cookie', async () => {
  const db = { prepare() { throw new Error('Must not query untrusted station identity'); } };
  assert.equal(await auth.current(db, { headers: { 'x-user-id': 'owner-1' } }), null);
});
test('login returns an HttpOnly cookie and persists only a token digest', async () => {
  const stored = auth.hash('Temporary-password!'), writes = [], headers = {};
  const db = { prepare(sql) { return { get: async () => ({ id: 5, password_hash: stored }), all: async (...keys) => keys.map(bucket => ({bucket, attempts: 1})), run: async (...args) => writes.push({sql, args}) }; } };
  let status;
  await auth.handle(db, { method: 'POST', headers: {}, socket: { remoteAddress: 'test-success' } }, {setHeader: (key,value) => headers[key] = value}, '/api/login', async () => ({ username: 'owner', password: 'Temporary-password!' }), async (_, code) => { status = code; });
  assert.equal(status, 200);
  assert.match(headers['Set-Cookie'], /HttpOnly; SameSite=Strict/);
  const token = /tong_session=([a-f0-9]{64})/.exec(headers['Set-Cookie'])[1];
  const session = writes.find(write => write.sql.includes('INSERT INTO login_sessions'));
  assert.notEqual(session.args[0], token);
  assert.equal(session.args[1], 5);
});
test('invalid password does not issue a session', async () => {
  const db = { prepare() { return { get: async () => ({ id: 1, password_hash: auth.hash('correct-password') }), all: async (...keys) => keys.map(bucket => ({bucket, attempts: 1})), run: async () => {} }; } };
  let status;
  await auth.handle(db, { method: 'POST', headers: {}, socket: {remoteAddress: 'test-failure'} }, {setHeader() { assert.fail('No cookie for failed login'); }}, '/api/login', async () => ({username: 'owner', password: 'incorrect'}), async (_, code) => { status = code; });
  assert.equal(status, 401);
});

test('forwarded addresses are accepted only from an explicit proxy with a single valid IP', () => {
  const previous = process.env.TONG_TRUSTED_PROXIES;
  try {
    delete process.env.TONG_TRUSTED_PROXIES;
    const req = {socket: {remoteAddress: '::ffff:127.0.0.1'}, headers: {'x-forwarded-for': '192.0.2.5'}};
    assert.equal(auth.clientAddress(req), '127.0.0.1');
    process.env.TONG_TRUSTED_PROXIES = '127.0.0.1';
    assert.equal(auth.clientAddress(req), '192.0.2.5');
    req.headers['x-forwarded-for'] = '192.0.2.5, 192.0.2.6';
    assert.equal(auth.clientAddress(req), '127.0.0.1');
    req.headers['x-forwarded-for'] = 'not-an-ip';
    assert.equal(auth.clientAddress(req), '127.0.0.1');
  } finally {
    if (previous === undefined) delete process.env.TONG_TRUSTED_PROXIES; else process.env.TONG_TRUSTED_PROXIES = previous;
  }
});
