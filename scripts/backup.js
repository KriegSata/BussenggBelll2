const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { tool } = require("./postgres-tools");
require("dotenv").config({ path: path.join(__dirname, "..", ".env"), quiet: true });

const dataDir = path.resolve(process.env.TONG_DATA_DIR || path.join(__dirname, "..", "data"));
const backupDir = path.join(dataDir, "backups");
const pendingPath = path.join(dataDir, "restore-pending.dump");

function requireUrl() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for PostgreSQL backups.");
  return process.env.DATABASE_URL;
}
function runTool(command, args) {
  const result = spawnSync(tool(command, process.env), ["--no-password", ...args], { encoding: "utf8", windowsHide: true });
  if (result.error && result.error.code === "ENOENT") throw new Error(`${command} is unavailable. Install PostgreSQL client tools and set PG_BIN to their bin directory, or add it to PATH.`);
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || `${command} failed`).trim());
  return result;
}
function safeName(name) {
  if (typeof name !== "string" || !/^[a-zA-Z0-9_-]+\.dump$/.test(name)) throw new Error("A valid PostgreSQL backup filename is required.");
  return path.join(backupDir, name);
}
function createBackup(label = "manual") {
  requireUrl();
  fs.mkdirSync(backupDir, { recursive: true });
  label = String(label).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || "manual";
  const name = `tong-backup-${label}-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID()}.dump`;
  const filename = path.join(backupDir, name);
  try { runTool("pg_dump", ["--format=custom", "--file", filename, process.env.DATABASE_URL]); }
  catch (error) { if (fs.existsSync(filename)) fs.unlinkSync(filename); throw error; }
  return { name, path: filename, size: fs.statSync(filename).size, created: new Date().toISOString() };
}
function listBackups() {
  if (!fs.existsSync(backupDir)) return [];
  return fs.readdirSync(backupDir).filter((name) => /^[a-zA-Z0-9_-]+\.dump$/.test(name)).flatMap((name) => {
    const filename = path.join(backupDir, name);
    const stat = fs.lstatSync(filename);
    return stat.isFile() && !stat.isSymbolicLink() ? [{ name, path: filename, size: stat.size, created: stat.mtime.toISOString() }] : [];
  }).sort((a, b) => b.created.localeCompare(a.created));
}
function stageRestoreBackup(name) {
  const filename = safeName(name);
  if (!fs.existsSync(filename)) throw new Error("Backup not found.");
  if (fs.existsSync(pendingPath)) throw new Error("A restore is already staged. Restart the server to apply it before staging another.");
  validateBackup(filename);
  fs.copyFileSync(filename, pendingPath, fs.constants.COPYFILE_EXCL);
  return { name };
}
function validateBackup(filename) {
  const listing = runTool("pg_restore", ["--list", filename]).stdout;
  for (const table of ["users", "settings", "stock_items", "custody_receipts", "saved_submissions"]) {
    if (!new RegExp(`TABLE public ${table} `).test(listing)) throw new Error("Backup is not a Tong PostgreSQL database.");
  }
  return listing;
}
function applyPendingRestore() {
  if (!fs.existsSync(pendingPath)) return false;
  requireUrl();
  const listing = validateBackup(pendingPath);
  createBackup("pre-restore");
  const missing = ['eod_review_events', 'eod_report_revisions', 'eod_spoilage_entries'].filter(table => !new RegExp(`TABLE public ${table} `).test(listing));
  if (!missing.length) {
    runTool("pg_restore", ["--clean", "--if-exists", "--no-owner", "--single-transaction", "--exit-on-error", "--dbname", process.env.DATABASE_URL, pendingPath]);
  } else {
    // Older archives cannot drop this newer table; remove its foreign keys in the same restore transaction.
    const sqlPath = path.join(dataDir, `restore-${randomUUID()}.sql`);
    try {
      runTool("pg_restore", ["--clean", "--if-exists", "--no-owner", "--file", sqlPath, pendingPath]);
      runTool("psql", ["--no-psqlrc", "--quiet", "--single-transaction", "--set=ON_ERROR_STOP=1", "--dbname", process.env.DATABASE_URL,
        "--command", `DROP TABLE IF EXISTS ${missing.map(table => `public.${table}`).join(", ")}`, "--file", sqlPath]);
    } finally { if (fs.existsSync(sqlPath)) fs.unlinkSync(sqlPath); }
  }
  fs.unlinkSync(pendingPath);
  return true;
}
function cleanOldBackups(keepCount = 30) {
  if (!Number.isInteger(keepCount) || keepCount < 1) throw new Error("Retention must be a positive integer.");
  for (const entry of listBackups().filter((e) => /^tong-backup-(hourly|daily|interval)-/.test(e.name)).slice(keepCount)) fs.unlinkSync(safeName(entry.name));
}
if (require.main === module) {
  try {
    const [command, value] = process.argv.slice(2);
    if (command === "create") console.log(createBackup(value || "manual"));
    else if (command === "list") console.table(listBackups().map(({ name, size, created }) => ({ name, size, created })));
    else if (command === "restore") { stageRestoreBackup(value); console.log("Restore staged. Restart the server to apply it."); }
    else if (command === "clean") cleanOldBackups(value === undefined ? 30 : Number(value));
    else throw new Error("Usage: node scripts/backup.js create [label] | list | restore <filename> | clean [keep]");
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { createBackup, listBackups, stageRestoreBackup, applyPendingRestore, cleanOldBackups };
