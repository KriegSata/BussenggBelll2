const { createBackup, cleanOldBackups } = require("./backup");

// Runs as a long-lived process and creates a backup on an interval.
// Usage: node scripts/backup-scheduler.js [intervalHours] [keepCount]

const intervalHours = Number(process.env.BACKUP_INTERVAL_HOURS || process.argv[2] || 24);
const requestedKeep = Number(process.env.BACKUP_KEEP || process.argv[3] || 30);
if (!Number.isFinite(intervalHours) || intervalHours <= 0) throw new Error('BACKUP_INTERVAL_HOURS must be a positive number.');
if (!Number.isInteger(requestedKeep) || requestedKeep < 1) throw new Error('BACKUP_KEEP must be a positive integer.');
const keepCount = requestedKeep;
const intervalMs = intervalHours * 60 * 60 * 1000;
if (intervalMs > 2147483647 || intervalMs < 1000) throw new Error('Backup interval must be between one second and 596 hours.');

function runBackup() {
  try {
    const label = intervalHours <= 1 ? "hourly" : intervalHours <= 24 ? "daily" : "interval";
    const backup = createBackup(label);
    cleanOldBackups(keepCount);
    console.log(`[${new Date().toISOString()}] Scheduled backup completed: ${backup.name}`);
  } catch (error) {
    console.error(`[${new Date().toISOString()}] Scheduled backup failed:`, error.message);
  }
}

console.log(`Backup scheduler started. Interval: ${intervalHours}h, keeping ${keepCount} backups.`);
runBackup(); // Run once immediately on start
setInterval(runBackup, intervalMs);
