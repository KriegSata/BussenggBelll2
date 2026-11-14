const { randomBytes, scryptSync, timingSafeEqual, createHash } = require('node:crypto');
const hash = password => { const salt = randomBytes(16).toString('hex'); return `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`; };
function verify(password, stored) {
  const [algorithm, salt, value] = (stored || '').split('$');
  if (algorithm !== 'scrypt' || !salt || !/^[a-f0-9]{128}$/.test(value || '')) return false;
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(value, 'hex'));
}
const digest = token => createHash('sha256').update(token).digest('hex');
async function install(db, now) {
  await db.exec(`CREATE TABLE IF NOT EXISTS login_sessions (token_hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES people_accounts(id) ON DELETE CASCADE, password_hash TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL)`);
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
const attempts = new Map();
async function handle(db, req, res, pathname, parseJson, json) {
  const cookie = value => res.setHeader('Set-Cookie', `tong_session=${value}; HttpOnly; SameSite=Strict; Path=/; ${process.env.NODE_ENV === 'production' ? 'Secure; ' : ''}`);
  if (pathname === '/api/logout' && req.method === 'POST') {
    const token = /tong_session=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
    if (token) await db.prepare('DELETE FROM login_sessions WHERE token_hash = ?').run(digest(token));
    cookie('; Max-Age=0'); await json(res, 200, { ok: true }); return true;
  }
  if (pathname !== '/api/login' || req.method !== 'POST') return false;
  if (req.headers.origin && req.headers.origin !== `${process.env.NODE_ENV === 'production' ? 'https' : 'http'}://${req.headers.host}`) { await json(res, 403, { error: 'Invalid sign-in origin.' }); return true; }
  const address = req.socket?.remoteAddress || 'unknown';
  const time = Date.now();
  for (const [key, entry] of attempts) if (entry.until <= time) attempts.delete(key);
  const attempt = attempts.get(address) || { count: 0, until: time + 15 * 60 * 1000 };
  if (attempt.count >= 20) { await json(res, 429, { error: 'Too many sign-in attempts. Try again in 15 minutes.' }); return true; }
  attempt.count++; attempts.set(address, attempt);
  const body = await parseJson(req);
  if (typeof body.username !== 'string' || typeof body.password !== 'string' || body.password.length > 128 || body.username.length > 50) { await json(res, 400, { error: 'Enter a username and password.' }); return true; }
  const person = await db.prepare('SELECT id, password_hash FROM people_accounts WHERE lower(username) = ?').get(body.username.trim().toLowerCase());
  if (!verify(body.password, person?.password_hash || hash('invalid-password'))) { await json(res, 401, { error: 'Incorrect username or password.' }); return true; }
  attempts.delete(address);
  const token = randomBytes(32).toString('hex');
  await db.prepare('DELETE FROM login_sessions WHERE expires_at <= CURRENT_TIMESTAMP').run();
  await db.prepare("INSERT INTO login_sessions (token_hash, account_id, password_hash, expires_at) VALUES (?,?,?,CURRENT_TIMESTAMP + INTERVAL '12 hours')").run(digest(token), person.id, person.password_hash);
  cookie(`${token}; Max-Age=43200`); await json(res, 200, { ok: true }); return true;
}
module.exports = { hash, verify, install, current, handle };
