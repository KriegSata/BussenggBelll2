// Account records for the future login integration. They do not create station identities.
const { randomBytes, scrypt } = require('node:crypto');
const { promisify } = require('node:util');
const deriveKey = promisify(scrypt);
const roles = ['OWNER', 'MANAGER', 'ACCOUNTANT', 'KITCHEN', 'WAITER', 'ONLINE_MARKETING'];
const staffRoles = ['ACCOUNTANT', 'KITCHEN', 'WAITER', 'ONLINE_MARKETING'];
const columns = 'id, user_id AS "userId", full_name AS "fullName", username, role';
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
function canManage(actor, role) {
  return actor.role === 'OWNER' || (actor.role === 'MANAGER' && staffRoles.includes(role));
}
async function listPeople(db, actor) {
  const people = await db.prepare(`SELECT ${columns} FROM people_accounts ORDER BY lower(full_name), id`).all();
  return { people: people.map(person => ({ ...person, canManage: canManage(actor, person.role) })), roles: actor.role === 'OWNER' ? roles : staffRoles };
}
async function listActivityPeople(db) {
  return db.prepare('SELECT user_id AS id, full_name AS name, role FROM people_accounts ORDER BY lower(full_name), id').all();
}
async function changePerson(db, actor, body, audit, now) {
  if (!['OWNER', 'MANAGER'].includes(actor.role)) throw fail('People management is available to Owner and Manager only.', 403);
  if (!['add', 'edit', 'delete'].includes(body.action)) throw fail('Choose a valid people action.');
  let existing;
  if (body.action !== 'add') {
    if (!Number.isSafeInteger(Number(body.id)) || Number(body.id) <= 0) throw fail('Choose a valid person.');
    existing = await db.prepare(`SELECT ${columns} FROM people_accounts WHERE id = ? FOR UPDATE`).get(Number(body.id));
    if (!existing) throw fail('Person not found. Refresh the list.', 404);
    if (!canManage(actor, existing.role)) throw fail('Only the Owner can manage Owner and Manager accounts.', 403);
  }
  if (body.action === 'delete') {
    await db.prepare('DELETE FROM people_accounts WHERE id = ?').run(existing.id);
    await audit(actor, 'PERSON_DELETED', 'people_account', existing.id, existing);
    return { deleted: true };
  }
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim().replace(/\s+/g, ' ') : '';
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  if (!fullName || fullName.length > 120) throw fail('Enter a full name of 1–120 characters.');
  if (!/^[a-z0-9][a-z0-9._-]{2,49}$/.test(username)) throw fail('Username must be 3–50 characters: letters, numbers, dots, underscores or hyphens.');
  if (!roles.includes(body.role)) throw fail('Choose a valid access role.');
  if (!canManage(actor, body.role)) throw fail('Managers can assign staff roles only.', 403);
  if (body.password !== undefined && typeof body.password !== 'string') throw fail('Enter a valid password.');
  const password = body.password || '';
  if ((body.action === 'add' || password !== '') && (password.length < 8 || password.length > 128)) throw fail('Password must be 8–128 characters.');
  let passwordHash = null;
  if (password) {
    const salt = randomBytes(16).toString('hex');
    const hash = await deriveKey(password, salt, 64);
    passwordHash = `scrypt$${salt}$${hash.toString('hex')}`;
  }
  let person;
  try {
    person = body.action === 'add'
      ? await db.prepare(`INSERT INTO people_accounts (full_name, username, role, password_hash, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?) RETURNING ${columns}`).get(fullName, username, body.role, passwordHash, actor.id, now(), now())
      : await db.prepare(`UPDATE people_accounts SET full_name = ?, username = ?, role = ?, password_hash = COALESCE(?, password_hash), updated_at = ? WHERE id = ? RETURNING ${columns}`).get(fullName, username, body.role, passwordHash, now(), existing.id);
  } catch (error) {
    if (error.code === '23505') throw fail('That username is already taken.', 409);
    throw error;
  }
  await audit(actor, body.action === 'add' ? 'PERSON_ADDED' : 'PERSON_UPDATED', 'people_account', person.id, { before: existing, after: person, passwordChanged: Boolean(password) });
  return { person };
}
module.exports = { listPeople, changePerson, listActivityPeople };
