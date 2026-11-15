const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);
const root = path.resolve(__dirname, '..');
// Snapshot preparation runs before the server starts, so load the same local
// connection settings the server uses before validating DATABASE_URL.
require('dotenv').config({ path: path.join(root, '.env') });

function configuration(base = root, env = process.env) {
  const configFile = path.join(base, '.snapshot-local.json');
  const local = fs.existsSync(configFile) ? JSON.parse(fs.readFileSync(configFile, 'utf8')) : {};
  const mode = env.NODE_ENV === 'production' ? 'off' : (env.TONG_SNAPSHOT_MODE || local.mode || 'replica');
  if (!['source', 'replica', 'off'].includes(mode)) throw new Error('Snapshot mode must be source, replica, or off.');
  const runtime = path.join(base, '.local-snapshot');
  return { base, env, mode, runtime, shared: path.join(base, 'snapshots', 'latest.sql'), local: path.join(runtime, 'latest.sql') };
}
function connection(env) {
  if (!env.DATABASE_URL) throw new Error('Set DATABASE_URL before using snapshots.');
  const url = new URL(env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('DATABASE_URL must be PostgreSQL.');
  const sslmode = url.searchParams.get('sslmode') || (env.PGSSL === 'disable' ? 'disable' : undefined);
  return { ...env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGDATABASE: decodeURIComponent(url.pathname.slice(1)), ...(url.password ? { PGPASSWORD: decodeURIComponent(url.password) } : {}), ...(sslmode ? { PGSSLMODE: sslmode } : {}) };
}
function tool(name, env) {
  if (env.PG_BIN) return path.join(env.PG_BIN, process.platform === 'win32' ? name + '.exe' : name);
  if (process.platform === 'win32') {
    const directory = path.join(env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL');
    if (fs.existsSync(directory)) {
      for (const version of fs.readdirSync(directory).sort((a, b) => Number(b) - Number(a))) {
        const executable = path.join(directory, version, 'bin', name + '.exe');
        if (fs.existsSync(executable)) return executable;
      }
    }
  }
  return name;
}
async function postgres(name, args, config) {
  const env = connection(config.env);
  try {
    return await run(tool(name, config.env), ['--no-password', ...args], { env, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  } catch (error) {
    throw new Error(toolFailure(name, error, env));
  }
}
function toolFailure(name, error, env) {
  if (error.code === 'ENOENT') return `${name} failed: PostgreSQL tool not found. Set PG_BIN to the PostgreSQL bin directory.`;
  let detail = String(error.stderr || '').trim();
  for (const secret of [env.DATABASE_URL, env.PGPASSWORD, env.PGPASSWORD && encodeURIComponent(env.PGPASSWORD)]) {
    if (secret) detail = detail.split(secret).join('[redacted]');
  }
  detail = detail.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[redacted connection]');
  const hint = /no password supplied|password authentication failed/i.test(detail)
    ? ' Re-enter the PostgreSQL password and set DATABASE_URL in this terminal.'
    : /version mismatch/i.test(detail) ? ' Set PG_BIN to client tools matching the PostgreSQL server version.'
    : /connection refused|could not connect|timeout expired/i.test(detail) ? ' Check that PostgreSQL is running and DATABASE_URL has the correct host and port.' : '';
  return `${name} failed: ${detail.slice(0, 1600) || 'Check database access and PostgreSQL tools (PG_BIN).'}${hint}`;
}
const hash = value => createHash('sha256').update(value).digest('hex');
function markerPath(config) {
  const env = connection(config.env);
  return path.join(config.runtime, `applied-${hash([env.PGHOST, env.PGPORT, env.PGUSER, env.PGDATABASE].join('|'))}.json`);
}
function atomicWrite(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.' + randomUUID() + '.tmp';
  try { fs.writeFileSync(temporary, value); fs.renameSync(temporary, file); }
  finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}
function remember(config, digest) { atomicWrite(markerPath(config), JSON.stringify({ sha256: digest, appliedAt: new Date().toISOString() }) + '\n'); }
async function dump(config, target) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = target + '.' + randomUUID() + '.tmp';
  try {
    await postgres('pg_dump', ['--format=plain', '--schema=public', '--clean', '--if-exists', '--no-owner', '--no-privileges', '--file', temporary], config);
    fs.renameSync(temporary, target);
  } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}
async function capture(config = configuration()) {
  if (config.mode === 'off') return false;
  const target = config.mode === 'source' ? config.shared : config.local;
  await dump(config, target);
  if (config.mode === 'source') remember(config, hash(fs.readFileSync(target)));
  return target;
}
async function prepare(config = configuration()) {
  if (config.mode === 'off') return false;
  if (!fs.existsSync(config.shared)) {
    if (config.mode === 'source') return false;
    throw new Error('The authoritative snapshot is missing. Ask the source owner to capture and publish snapshots/latest.sql, then pull again. Use TONG_SNAPSHOT_MODE=off only for independent development.');
  }
  const digest = hash(fs.readFileSync(config.shared));
  const marker = markerPath(config);
  if (fs.existsSync(marker) && JSON.parse(fs.readFileSync(marker, 'utf8')).sha256 === digest) return false;
  // A dedicated local application database is required. Keep the previous state outside Git.
  await dump(config, path.join(config.runtime, 'before-restore.sql'));
  await postgres('psql', ['--no-psqlrc', '--quiet', '--single-transaction', '--set=ON_ERROR_STOP=1', '--command', 'DROP SCHEMA IF EXISTS public CASCADE;', '--file', config.shared], config);
  remember(config, digest);
  return true;
}

function createQueue(job, { delay = 2000, onError = error => console.error('[snapshot]', error.message) } = {}) {
  let timer, running, dirty = false;
  async function flush() {
    clearTimeout(timer); timer = undefined;
    if (running) { await running; if (dirty) return flush(); return; }
    if (!dirty) return;
    dirty = false;
    running = Promise.resolve().then(job).catch(error => { onError(error); }).finally(() => { running = undefined; });
    await running;
    if (dirty) return flush();
  }
  function schedule() {
    dirty = true;
    // Start at most two seconds after the first change, even during continuous input.
    if (!timer && !running) timer = setTimeout(flush, delay);
  }
  return { schedule, flush };
}
let queue;
function recordChange() {
  if (process.env.TONG_SNAPSHOT_ACTIVE !== '1' || process.env.NODE_ENV === 'production') return;
  queue ||= createQueue(() => capture());
  queue.schedule();
}
async function flushPending() { if (queue) await queue.flush(); }

async function cli() {
  const command = process.argv[2];
  if (command === 'source') {
    if (process.env.NODE_ENV === 'production') throw new Error('Development snapshots are disabled in production.');
    // Capture before persisting the source designation: failed credentials leave setup unchanged.
    const config = { ...configuration(), mode: 'source' };
    await capture(config);
    atomicWrite(path.join(root, '.snapshot-local.json'), JSON.stringify({ mode: 'source' }, null, 2) + '\n');
    console.log('Source configured; snapshots/latest.sql captured. Commit and push it to publish.');
  } else if (command === 'capture') {
    const output = await capture();
    console.log(output ? `Snapshot saved: ${path.relative(root, output)}` : 'Snapshots disabled.');
  } else if (command === 'restore') {
    console.log(await prepare() ? 'Shared snapshot restored.' : 'Snapshot unchanged or disabled.');
  } else throw new Error('Usage: node scripts/snapshot.js source | capture | restore');
}
if (require.main === module) cli().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { configuration, capture, prepare, createQueue, recordChange, flushPending, toolFailure };
