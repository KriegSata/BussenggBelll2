const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createTestDatabase } = require('./helpers/postgres');

test('PostgreSQL restart restores a validated snapshot and preserves a safety backup', async () => {
  const cleanup = await createTestDatabase();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tong-restore-'));
  const run = (script) => execFileSync(process.execPath, ['-e', `
    (async () => {
      const assert = require('node:assert/strict');
      const { db } = require('./src/db'); const { ready } = require('./src/database/migrate');
      const backup = require('./scripts/backup');
      try { await ready; ${script} } finally { await db.close(); }
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `], { cwd: path.join(__dirname, '..'), env: { ...process.env, TONG_DATA_DIR: dir }, encoding: 'utf8', timeout: 30000 });
  try {
    run(`
      await db.prepare('UPDATE stock_items SET on_hand = 123 WHERE id = 1').run();
      await db.prepare('INSERT INTO inventory_preferences (stock_item_id, visible, sort_order) VALUES (1, 0, 99)').run();
      const waste = await db.prepare("INSERT INTO service_logs (kind,stock_item_id,kilos,service,decision,reason,actor_id,created_at) VALUES ('LEFTOVER',1,2,'LUNCH','DISCARD','Original spoilage','waiter-1',CURRENT_TIMESTAMP) RETURNING id").get();
      const report = await db.prepare("INSERT INTO eod_reports (reference,submitted_by,role,report_date,service,payload,created_at,updated_at) VALUES ('RESTORE-EOD','waiter-1','WAITER',CURRENT_DATE,'LUNCH','{}',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id").get();
      await db.prepare("INSERT INTO eod_spoilage_entries (eod_report_id,service_log_id,stock_item_id,kilos,reason,created_by,created_at) VALUES (?,?,1,2,'Original spoilage','waiter-1',CURRENT_TIMESTAMP)").run(report.id, waste.id);
      const saved = await db.prepare('SELECT * FROM eod_reports WHERE id = ?').get(report.id);
      await require('./src/eod-history').appendRevision(db, saved);
      await db.prepare("INSERT INTO eod_review_events (eod_report_id,revision_id,action,reviewer_id,note,created_at) SELECT eod_report_id,id,'review','manager-1','Preserved review',CURRENT_TIMESTAMP FROM eod_report_revisions").run();
      const first = backup.createBackup('test');
      const second = backup.createBackup('test');
      assert.notEqual(first.name, second.name);
      backup.stageRestoreBackup(first.name);
      assert.throws(() => backup.stageRestoreBackup(second.name), /already staged/);
      await db.prepare('UPDATE stock_items SET on_hand = 456 WHERE id = 1').run();
      await db.prepare("UPDATE eod_spoilage_entries SET reason = 'Later spoilage snapshot'").run();
    `);
    run(`
      assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id = 1').get()).on_hand, 123);
      assert.deepEqual(await db.prepare('SELECT visible, sort_order FROM inventory_preferences WHERE stock_item_id = 1').get(), { visible: 0, sort_order: 99 });
      assert.deepEqual(await db.prepare('SELECT e.kilos, e.reason, s.reason AS source_reason, r.reference FROM eod_spoilage_entries e JOIN service_logs s ON s.id = e.service_log_id JOIN eod_reports r ON r.id = e.eod_report_id').get(), { kilos: 2, reason: 'Original spoilage', source_reason: 'Original spoilage', reference: 'RESTORE-EOD' });
      assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM eod_report_revisions').get()).count, 1);
      assert.equal((await db.prepare('SELECT legacy_baseline FROM eod_report_revisions').get()).legacy_baseline, false);
      assert.equal((await db.prepare('SELECT note FROM eod_review_events').get()).note, 'Preserved review');
      const safety = backup.listBackups().find(row => row.name.startsWith('tong-backup-pre-restore-'));
      assert.ok(safety);
      assert.throws(() => backup.stageRestoreBackup('../tong.db'), /valid PostgreSQL backup/);
      assert.throws(() => backup.cleanOldBackups(0), /positive integer/);
      backup.stageRestoreBackup(safety.name);
    `);
    run(`
      assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id = 1').get()).on_hand, 456);
      assert.equal((await db.prepare('SELECT reason FROM eod_spoilage_entries').get()).reason, 'Later spoilage snapshot');
      const { execFileSync } = require('node:child_process');
      const oldBackup = require('node:path').join(process.env.TONG_DATA_DIR, 'backups', 'before-spoilage.dump');
      execFileSync(require('./scripts/postgres-tools').tool('pg_dump',process.env), ['--format=custom', '--exclude-table=public.eod_spoilage_entries', '--exclude-table=public.eod_report_revisions', '--exclude-table=public.eod_review_events', '--file', oldBackup, new URL(process.env.DATABASE_URL).pathname.slice(1)], { windowsHide: true, env: {...process.env, PGHOST:new URL(process.env.DATABASE_URL).hostname, PGPORT:new URL(process.env.DATABASE_URL).port || '5432', PGUSER:decodeURIComponent(new URL(process.env.DATABASE_URL).username), PGPASSWORD:decodeURIComponent(new URL(process.env.DATABASE_URL).password)} });
      backup.stageRestoreBackup('before-spoilage.dump');
      await db.prepare('UPDATE stock_items SET on_hand = 789 WHERE id = 1').run();
      await db.exec('CREATE VIEW restore_blocker AS SELECT id FROM stock_items');
    `);
    assert.throws(() => run(''), /depend on it|dependent objects/);
    const check = new (require('pg').Pool)({ connectionString: process.env.DATABASE_URL });
    try {
      assert.equal((await check.query('SELECT on_hand FROM stock_items WHERE id = 1')).rows[0].on_hand, 789);
      assert.equal((await check.query('SELECT reason FROM eod_spoilage_entries')).rows[0].reason, 'Later spoilage snapshot');
      assert.equal((await check.query('SELECT note FROM eod_review_events')).rows[0].note, 'Preserved review');
      await check.query('DROP VIEW restore_blocker');
    } finally { await check.end(); }
    run(`
      assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id = 1').get()).on_hand, 456);
      assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM eod_spoilage_entries').get()).count, 0);
      assert.equal((await db.prepare("SELECT reference FROM eod_reports WHERE reference = 'RESTORE-EOD'").get()).reference, 'RESTORE-EOD');
      assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM eod_report_revisions').get()).count, 1);
      assert.equal((await db.prepare('SELECT legacy_baseline FROM eod_report_revisions').get()).legacy_baseline, true);
      assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM eod_review_events').get()).count, 0);
      const fs = require('node:fs');
      const path = require('node:path');
      fs.writeFileSync(path.join(process.env.TONG_DATA_DIR, 'backups', 'broken.dump'), 'broken');
      assert.throws(() => backup.stageRestoreBackup('broken.dump'));
      fs.writeFileSync(path.join(process.env.TONG_DATA_DIR, 'restore-pending.dump'), 'broken');
      assert.throws(() => backup.applyPendingRestore());
      assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id = 1').get()).on_hand, 456);
    `);
  } finally {
    await cleanup();
    assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
