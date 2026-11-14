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
const digest = token => createHash('sha256').update(token).digest('hex');
async function install(db, now) {
  await db.exec(`CREATE TABLE IF NOT EXISTS login_sessions (token_hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES people_accounts(id) ON DELETE CASCADE, password_hash TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL)`);
  await db.exec(`CREATE TABLE IF NOT EXISTS login_attempts (
    bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at TIMESTAMPTZ NOT NULL
  )`);
  if (process.env.NODE_ENV === 'production') return;
  const users = await db.prepare('SELECT id, name, role FROM users WHERE id IN (?,?,?,?,?,?)').all('owner-1','manager-1','accountant-1','kitchen-1','waiter-1','marketing-1');
  for (const user of users) {
    const username = user.role.toLowerCase();
    if (await db.prepare('SELECT id FROM people_accounts WHERE lower(username) = ?').get(username)) continue;
    await db.prepare('INSERT INTO people_accounts (full_name, username, role, password_hash, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING').run(user.name, username, user.role, hash('TongTemp2026!'), 'owner-1', now(), now());
  }
}
async function current(db, req) {
  const token = /(?:^|;\s*)tong_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  if (!token) return null;
  const person = await db.prepare(`SELECT p.user_id AS id, p.full_name AS name, p.role FROM login_sessions s JOIN people_accounts p ON p.id = s.account_id WHERE s.token_hash = ? AND s.expires_at > CURRENT_TIMESTAMP AND s.password_hash = p.password_hash`).get(digest(token));
  if (!person) return null;
  person.station = person.role.replaceAll('_', ' ');
  await db.prepare('INSERT INTO users (id,name,role,station) VALUES (?,?,?,?) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, station = EXCLUDED.station').run(person.id, person.name, person.role, person.station);
  return person;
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
  if (pathname === '/api/session' && req.method === 'GET') {
    const user = await current(db, req);
    await json(res, user ? 200 : 401, user ? { user } : { error: 'Sign-in required.' });
    return true;
  }
  const cookie = value => res.setHeader('Set-Cookie', `tong_session=${value}; HttpOnly; SameSite=Strict; Path=/; ${process.env.NODE_ENV === 'production' ? 'Secure; ' : ''}`);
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
  const person = await db.prepare('SELECT id, password_hash FROM people_accounts WHERE lower(username) = ?').get(username);
  if (!await verifyAsync(body.password, person?.password_hash || dummyHash)) { await json(res, 401, { error: 'Incorrect username or password.' }); return true; }
  // Remove only this successful attempt, retaining failures from this and other accounts.
  await db.prepare('UPDATE login_attempts SET attempts = GREATEST(0, attempts - 1) WHERE bucket IN (?, ?)').run(...attempt.keys);
  const token = randomBytes(32).toString('hex');
  await db.prepare('DELETE FROM login_sessions WHERE expires_at <= CURRENT_TIMESTAMP').run();
  await db.prepare("INSERT INTO login_sessions (token_hash, account_id, password_hash, expires_at) VALUES (?,?,?,CURRENT_TIMESTAMP + INTERVAL '12 hours')").run(digest(token), person.id, person.password_hash);
  cookie(`${token}; Max-Age=43200`); await json(res, 200, { ok: true }); return true;
}
module.exports = { hash, verify, install, current, handle, clientAddress, reserveAttempt };
