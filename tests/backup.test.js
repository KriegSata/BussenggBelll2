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
      const { db, ready } = require('./src/db');
      const backup = require('./scripts/backup');
      try { await ready; ${script} } finally { await db.close(); }
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `], { cwd: path.join(__dirname, '..'), env: { ...process.env, TONG_DATA_DIR: dir }, encoding: 'utf8', timeout: 30000 });
  try {
    run(`
      await db.prepare('UPDATE stock_items SET on_hand = 123 WHERE id = 1').run();
      await db.prepare('INSERT INTO inventory_preferences (stock_item_id, visible, sort_order) VALUES (1, 0, 99)').run();
      const first = backup.createBackup('test');
      const second = backup.createBackup('test');
      assert.notEqual(first.name, second.name);
      backup.stageRestoreBackup(first.name);
      assert.throws(() => backup.stageRestoreBackup(second.name), /already staged/);
      await db.prepare('UPDATE stock_items SET on_hand = 456 WHERE id = 1').run();
    `);
    run(`
      assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id = 1').get()).on_hand, 123);
      assert.deepEqual(await db.prepare('SELECT visible, sort_order FROM inventory_preferences WHERE stock_item_id = 1').get(), { visible: 0, sort_order: 99 });
      const safety = backup.listBackups().find(row => row.name.startsWith('tong-backup-pre-restore-'));
      assert.ok(safety);
      assert.throws(() => backup.stageRestoreBackup('../tong.db'), /valid PostgreSQL backup/);
      assert.throws(() => backup.cleanOldBackups(0), /positive integer/);
      backup.stageRestoreBackup(safety.name);
    `);
    run(`
      assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id = 1').get()).on_hand, 456);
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
