const { randomBytes, scryptSync, scrypt, timingSafeEqual, createHash } = require('node:crypto');
const { promisify } = require('node:util');
const { isIP } = require('node:net');
const deriveKey = promisify(scrypt);
const hash = password => { const salt = randomBytes(16).toString('hex'); return `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`; };
function verify(password, stored) {
  const [algorithm, salt, value] = (stored || '').split('$');
  if (algorithm !== 'scrypt' || !salt || !/^[a-f0-9]{128}$/.test(value || '')) return false;
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(value, 'hex'));
}
async function hashAsync(password) { const salt = randomBytes(16).toString('hex'); return `scrypt$${salt}$${(await deriveKey(password, salt, 64)).toString('hex')}`; }
const sessionToken = req => /(?:^|;\s*)tong_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
const digest = token => createHash('sha256').update(token).digest('hex');
async function install(db, now) {
  await db.exec(`CREATE TABLE IF NOT EXISTS login_sessions (token_hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES people_accounts(id) ON DELETE CASCADE, password_hash TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL)`);
  await db.exec(`CREATE TABLE IF NOT EXISTS login_attempts (
    bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at TIMESTAMPTZ NOT NULL
  )`);
  await db.exec('ALTER TABLE people_accounts ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE');
  if (process.env.NODE_ENV === 'production') return;
  const users = await db.prepare('SELECT id, name, role FROM users WHERE id IN (?,?,?,?,?,?)').all('owner-1','manager-1','accountant-1','kitchen-1','waiter-1','marketing-1');
  for (const user of users) {
    const username = user.role.toLowerCase();
    if (await db.prepare('SELECT id FROM people_accounts WHERE lower(username) = ?').get(username)) continue;
    await db.prepare('INSERT INTO people_accounts (full_name, username, role, password_hash, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING').run(user.name, username, user.role, hash('TongTemp2026!'), 'owner-1', now(), now());
  }
}
async function current(db, req) {
  const token = sessionToken(req);
  if (!token) return null;
  const row = await db.prepare(`SELECT p.user_id AS id, p.full_name AS name, p.username, p.role, p.must_change_password AS "mustChangePassword",
    p.id AS "accountId", p.password_hash AS "passwordHash", s.token_hash AS "tokenHash"
    FROM login_sessions s JOIN people_accounts p ON p.id = s.account_id
    WHERE s.token_hash = ? AND s.expires_at > CURRENT_TIMESTAMP AND s.password_hash = p.password_hash`).get(digest(token));
  if (!row) return null;
  req.authSession = row;
  const person = { id: row.id, name: row.name, username: row.username, role: row.role, mustChangePassword: row.mustChangePassword, station: row.role.replaceAll('_', ' ') };
  await db.prepare('INSERT INTO users (id,name,role,station) VALUES (?,?,?,?) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, station = EXCLUDED.station').run(person.id, person.name, person.role, person.station);
  return person;
}
function setCookie(res, value) { res.setHeader('Set-Cookie', `tong_session=${value}; HttpOnly; SameSite=Strict; Path=/; ${process.env.NODE_ENV === 'production' ? 'Secure; ' : ''}`); }
async function createSession(db, accountId, passwordHash) {
  const token = randomBytes(32).toString('hex');
  await db.prepare("INSERT INTO login_sessions (token_hash, account_id, password_hash, expires_at) VALUES (?,?,?,CURRENT_TIMESTAMP + INTERVAL '12 hours')").run(digest(token), accountId, passwordHash);
  return token;
}
async function accountAction(db, req, res, pathname, parseJson, json) {
  const user = await current(db, req);
  if (!user) { await json(res, 401, { error: 'Sign-in required.' }); return; }
  if (user.mustChangePassword && pathname !== '/api/account/password') { await json(res, 403, { error: 'Change your temporary password before continuing.', code: 'PASSWORD_CHANGE_REQUIRED' }); return; }
  const session = req.authSession;
  const body = await parseJson(req);
  if (pathname === '/api/people/reset-password' && req.method === 'POST') {
    if (user.role !== 'OWNER') { await json(res, 403, { error: 'Only the Owner can reset staff passwords.' }); return; }
    if (!Number.isSafeInteger(body.id) || body.id <= 0) { await json(res, 400, { error: 'Choose a valid staff account.' }); return; }
    await db.exec('BEGIN');
    try {
      const target = await db.prepare('SELECT id, role, username FROM people_accounts WHERE id = ? FOR UPDATE').get(body.id);
      if (!target || target.role === 'OWNER') {
        await db.exec('ROLLBACK'); await json(res, target ? 403 : 404, { error: target ? 'Password recovery is available for non-Owner accounts only.' : 'Staff account not found.' }); return;
      }
      const temporaryPassword = randomBytes(15).toString('base64url') + '!9';
      await db.prepare('UPDATE people_accounts SET password_hash = ?, must_change_password = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(await hashAsync(temporaryPassword), target.id);
      await db.prepare('DELETE FROM login_sessions WHERE account_id = ?').run(target.id);
      await db.prepare('DELETE FROM login_attempts WHERE bucket = ?').run(`account:${digest(target.username.toLowerCase())}`);
      await db.exec('COMMIT');
      await json(res, 200, { temporaryPassword }); return;
    } catch (error) { await db.exec('ROLLBACK'); throw error; }
  }
  if (pathname === '/api/account/password' && req.method === 'POST') {
    if (!user.mustChangePassword) { await json(res, 400, { error: 'This account does not require a password change.' }); return; }
    if (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 128 || body.password !== body.confirmPassword) { await json(res, 400, { error: 'Enter matching passwords of 8–128 characters.' }); return; }
    if (await verifyAsync(body.password, session.passwordHash)) { await json(res, 400, { error: 'Choose a password different from the temporary password.' }); return; }
    const passwordHash = await hashAsync(body.password);
    await db.exec('BEGIN');
    try {
      // A concurrent Owner reset must not be overwritten by an older restricted session.
      const changed = await db.prepare('UPDATE people_accounts SET password_hash = ?, must_change_password = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND password_hash = ? AND must_change_password = TRUE').run(passwordHash, session.accountId, session.passwordHash);
      if (!changed.changes) { await db.exec('ROLLBACK'); await json(res, 401, { error: 'Your password was reset again. Sign in with the latest temporary password.' }); return; }
      await db.prepare('DELETE FROM login_sessions WHERE account_id = ?').run(session.accountId);
      const token = await createSession(db, session.accountId, passwordHash);
      await db.exec('COMMIT'); setCookie(res, `${token}; Max-Age=43200`);
      await json(res, 200, { ok: true }); return;
    } catch (error) { await db.exec('ROLLBACK'); throw error; }
  }
  await json(res, 405, { error: 'Method not allowed.' });
}

function clientAddress(req) {
  const normalize = value => value.startsWith('::ffff:') ? value.slice(7) : value;
  const peer = normalize(req.socket?.remoteAddress || 'unknown');
  const proxies = (process.env.TONG_TRUSTED_PROXIES || '').split(',').map(value => normalize(value.trim())).filter(value => isIP(value));
  const forwarded = req.headers['x-forwarded-for'];
  // Only trust an explicitly listed proxy that overwrites X-Forwarded-For with one address.
  if (proxies.includes(peer) && typeof forwarded === 'string' && isIP(forwarded.trim())) return normalize(forwarded.trim());
  return peer;
}
async function reserveAttempt(db, username, address) {
  const keys = [`account:${digest(username)}`, `ip:${digest(address)}`];
  await db.prepare('DELETE FROM login_attempts WHERE expires_at <= CURRENT_TIMESTAMP').run();
  const rows = await db.prepare(`INSERT INTO login_attempts (bucket, attempts, expires_at)
    VALUES (?, 1, CURRENT_TIMESTAMP + INTERVAL '15 minutes'), (?, 1, CURRENT_TIMESTAMP + INTERVAL '15 minutes')
    ON CONFLICT (bucket) DO UPDATE SET
      attempts = CASE WHEN login_attempts.expires_at <= CURRENT_TIMESTAMP THEN 1 ELSE LEAST(login_attempts.attempts + 1, 1000000) END,
      expires_at = CASE WHEN login_attempts.expires_at <= CURRENT_TIMESTAMP THEN CURRENT_TIMESTAMP + INTERVAL '15 minutes' ELSE login_attempts.expires_at END
    RETURNING bucket, attempts`).all(...keys);
  return { keys, allowed: rows.every(row => row.attempts <= (row.bucket.startsWith('account:') ? 10 : 40)) };
}
// One fixed dummy hash avoids extra hashing work for unknown accounts.
const dummyHash = hash('invalid-password');
async function verifyAsync(password, stored) {
  const [algorithm, salt, value] = (stored || '').split('$');
  if (algorithm !== 'scrypt' || !salt || !/^[a-f0-9]{128}$/.test(value || '')) return false;
  return timingSafeEqual(await deriveKey(password, salt, 64), Buffer.from(value, 'hex'));
}
async function handle(db, req, res, pathname, parseJson, json) {
  if (['/api/people/reset-password', '/api/account/password'].includes(pathname)) { await accountAction(db, req, res, pathname, parseJson, json); return true; }
  if (pathname === '/api/session' && req.method === 'GET') {
    const user = await current(db, req);
    await json(res, user ? 200 : 401, user ? { user } : { error: 'Sign-in required.' });
    return true;
  }
  const cookie = value => setCookie(res, value);
  if (pathname === '/api/logout' && req.method === 'POST') {
    const token = /tong_session=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
    if (token) await db.prepare('DELETE FROM login_sessions WHERE token_hash = ?').run(digest(token));
    cookie('; Max-Age=0'); await json(res, 200, { ok: true }); return true;
  }
  if (pathname !== '/api/login' || req.method !== 'POST') return false;
  if (req.headers.origin && req.headers.origin !== `${process.env.NODE_ENV === 'production' ? 'https' : 'http'}://${req.headers.host}`) { await json(res, 403, { error: 'Invalid sign-in origin.' }); return true; }
  const body = await parseJson(req);
  if (!body || typeof body.username !== 'string' || typeof body.password !== 'string' || body.password.length > 128 || body.username.length > 50 || !body.username.trim()) { await json(res, 400, { error: 'Enter a username and password.' }); return true; }
  const username = body.username.trim().toLowerCase();
  const attempt = await reserveAttempt(db, username, clientAddress(req));
  if (!attempt.allowed) {
    res.setHeader('Retry-After', '900');
    await json(res, 429, { error: 'Too many sign-in attempts. Try again in 15 minutes.' }); return true;
  }
  const person = await db.prepare('SELECT id, password_hash, must_change_password FROM people_accounts WHERE lower(username) = ?').get(username);
  if (!await verifyAsync(body.password, person?.password_hash || dummyHash)) { await json(res, 401, { error: 'Incorrect username or password.' }); return true; }
  // Remove only this successful attempt, retaining failures from this and other accounts.
  await db.prepare('UPDATE login_attempts SET attempts = GREATEST(0, attempts - 1) WHERE bucket IN (?, ?)').run(...attempt.keys);
  await db.prepare('DELETE FROM login_sessions WHERE expires_at <= CURRENT_TIMESTAMP').run();
  const token = await createSession(db, person.id, person.password_hash);
  cookie(`${token}; Max-Age=43200`); await json(res, 200, { ok: true, mustChangePassword: Boolean(person.must_change_password) }); return true;
}
module.exports = { hash, verify, install, current, handle, clientAddress, reserveAttempt };
