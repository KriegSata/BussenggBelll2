const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const dataDir = path.resolve(process.env.TONG_DATA_DIR || path.join(__dirname, '..', 'data'));
const backupDir = path.join(dataDir, 'backups');
const dbPath = path.join(dataDir, 'tong.db');
const pendingPath = path.join(dataDir, 'restore-pending.db');

function validateDatabase(filename) {
  const check = new DatabaseSync(filename, { readOnly: true });
  try {
    const results = check.prepare('PRAGMA integrity_check').all();
    if (results.length !== 1 || results[0].integrity_check !== 'ok') throw new Error('Backup failed database integrity check.');
    if (check.prepare('PRAGMA foreign_key_check').all().length) throw new Error('Backup contains invalid record references.');
    for (const table of ['users', 'stock_items', 'requests', 'custody_receipts', 'saved_submissions']) {
      if (!check.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)) throw new Error('Backup is not a Tong operations database.');
    }
  } finally { check.close(); }
}

function backupFile(name) {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9_-]+\.db$/.test(name)) throw new Error('A valid backup filename is required.');
  const filename = path.join(backupDir, name);
  const stat = fs.lstatSync(filename);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Backup must be a regular file.');
  return filename;
}

function createBackup(label = 'manual') {
  if (!fs.existsSync(dbPath)) throw new Error('Database not found. Start the application first.');
  fs.mkdirSync(backupDir, { recursive: true });
  label = String(label).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'manual';
  const name = `tong-backup-${label}-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID()}.db`;
  const filename = path.join(backupDir, name);
  const source = new DatabaseSync(dbPath);
  try {
    source.exec('PRAGMA busy_timeout = 5000');
    source.exec(`VACUUM INTO '${filename.replaceAll("'", "''")}'`);
    validateDatabase(filename);
  } catch (error) {
    if (fs.existsSync(filename)) fs.unlinkSync(filename);
    throw error;
  } finally { source.close(); }
  return { name, path: filename, size: fs.statSync(filename).size, created: new Date().toISOString() };
}

function listBackups() {
  if (!fs.existsSync(backupDir)) return [];
  return fs.readdirSync(backupDir).filter((name) => /^[a-zA-Z0-9_-]+\.db$/.test(name)).flatMap((name) => {
    const filename = path.join(backupDir, name);
    const stat = fs.lstatSync(filename);
    return stat.isFile() && !stat.isSymbolicLink() ? [{ name, path: filename, size: stat.size, created: stat.mtime.toISOString() }] : [];
  }).sort((a, b) => b.created.localeCompare(a.created));
}

function stageRestoreBackup(name) {
  const filename = backupFile(name);
  validateDatabase(filename);
  if (fs.existsSync(pendingPath)) throw new Error('A restore is already staged. Restart the server to apply it before staging another.');
  fs.copyFileSync(filename, pendingPath, fs.constants.COPYFILE_EXCL);
  return { name };
}

// Called before the application opens its database. Other server processes must be stopped.
function applyPendingRestore() {
  if (!fs.existsSync(pendingPath)) return false;
  validateDatabase(pendingPath);
  if (fs.existsSync(dbPath)) {
    createBackup('pre-restore');
    const current = new DatabaseSync(dbPath);
    try {
      current.exec('PRAGMA busy_timeout = 5000');
      const checkpoint = current.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
      if (checkpoint.busy) throw new Error('Stop other database connections before restoring.');
      // Switching journal modes also refuses replacement while another process uses WAL.
      const mode = current.prepare('PRAGMA journal_mode = DELETE').get();
      if (mode.journal_mode !== 'delete') throw new Error('Could not safely close the database journal.');
    } finally { current.close(); }
  }
  fs.renameSync(pendingPath, dbPath);
  return true;
}

function cleanOldBackups(keepCount = 30) {
  if (!Number.isInteger(keepCount) || keepCount < 1) throw new Error('Retention must be a positive integer.');
  // Scheduled retention never removes manual backups or pre-restore safety snapshots.
  const scheduled = listBackups().filter((entry) => /^tong-backup-(hourly|daily|interval)-/.test(entry.name));
  for (const entry of scheduled.slice(keepCount)) fs.unlinkSync(backupFile(entry.name));
}

if (require.main === module) {
  try {
    const [command, value] = process.argv.slice(2);
    if (command === 'create') console.log(createBackup(value || 'manual'));
    else if (command === 'list') console.table(listBackups().map(({ name, size, created }) => ({ name, size, created })));
    else if (command === 'restore') {
      stageRestoreBackup(value);
      console.log('Restore staged. Restart the server to apply it; a safety backup will be created first.');
    } else if (command === 'clean') cleanOldBackups(value === undefined ? 30 : Number(value));
    else throw new Error('Usage: node scripts/backup.js create [label] | list | restore <filename> | clean [keep]');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { createBackup, listBackups, stageRestoreBackup, applyPendingRestore, cleanOldBackups, validateDatabase };
