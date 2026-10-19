const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('restart restores verified snapshot and preserves committed WAL data in safety backup', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tong-restore-'));
  const run = (script) => execFileSync(process.execPath, ['-e', script], {
    cwd: path.join(__dirname, '..'), env: { ...process.env, TONG_DATA_DIR: dir }, encoding: 'utf8'
  });
  try {
    run(`
      const { db } = require('./src/db');
      const backup = require('./scripts/backup');
      db.prepare('UPDATE stock_items SET on_hand = 123 WHERE id = 1').run();
      const first = backup.createBackup('test');
      const second = backup.createBackup('test');
      require('node:assert/strict').notEqual(first.name, second.name);
      backup.stageRestoreBackup(first.name);
      db.prepare('UPDATE stock_items SET on_hand = 456 WHERE id = 1').run();
      process.exit(0);
    `);
    run(`
      const assert = require('node:assert/strict');
      const { db } = require('./src/db');
      const backup = require('./scripts/backup');
      assert.equal(db.prepare('SELECT on_hand FROM stock_items WHERE id = 1').get().on_hand, 123);
      const safety = backup.listBackups().find(row => row.name.startsWith('tong-backup-pre-restore-'));
      assert.ok(safety);
      const saved = new (require('node:sqlite').DatabaseSync)(safety.path, { readOnly: true });
      assert.equal(saved.prepare('SELECT on_hand FROM stock_items WHERE id = 1').get().on_hand, 456);
      saved.close();
      assert.throws(() => backup.stageRestoreBackup('../tong.db'), /valid backup/);
      assert.throws(() => backup.cleanOldBackups(0), /positive integer/);
      db.close();
    `);
    run(`
      const fs = require('node:fs');
      const path = require('node:path');
      const { DatabaseSync } = require('node:sqlite');
      const backup = require('./scripts/backup');
      const unrelated = path.join(process.env.TONG_DATA_DIR, 'backups', 'unrelated.db');
      new DatabaseSync(unrelated).close();
      require('node:assert/strict').throws(() => backup.stageRestoreBackup('unrelated.db'), /not a Tong/);
      fs.writeFileSync(path.join(process.env.TONG_DATA_DIR, 'restore-pending.db'), 'broken database');
      require('node:assert/strict').throws(() => backup.applyPendingRestore());
      const db = new DatabaseSync(path.join(process.env.TONG_DATA_DIR, 'tong.db'));
      require('node:assert/strict').equal(db.prepare('SELECT on_hand FROM stock_items WHERE id = 1').get().on_hand, 123);
      db.close();
    `);
  } finally {
    assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
