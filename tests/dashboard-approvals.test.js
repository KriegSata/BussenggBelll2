const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createTestDatabase } = require('./helpers/postgres');

test('overview count includes all pending approvals and drops as they are approved', async () => {
  const cleanup = await createTestDatabase();
  const { db } = require('../src/db'); const { ready } = require('../src/database/migrate');
  try {
    await ready;
    const { dashboard } = require('../src/server');
    const baseline = (await dashboard()).awaitingApprovals;
    await db.prepare("INSERT INTO requests (reference,service,requested_by,status,created_at) VALUES ('COUNT-STOCK','LUNCH','manager-1','DRAFT',CURRENT_TIMESTAMP)").run();
    const purchase = await db.prepare("INSERT INTO purchase_requests (reference,prepared_by,status,created_at) VALUES ('COUNT-PURCHASE','accountant-1','PENDING_APPROVAL',CURRENT_TIMESTAMP)").run();
    // More than a page of payments must all contribute to the count.
    for (let i = 0; i < 7; i++) await db.prepare("INSERT INTO payments (reference,purchase_request_id,amount,method,prepared_by,status,created_at) VALUES (?, ?,10,'CASH','accountant-1','PENDING_APPROVAL',CURRENT_TIMESTAMP)").run(`COUNT-PAY-${i}`, purchase.lastInsertRowid);
    assert.equal((await dashboard()).awaitingApprovals, baseline + 9);
    await db.prepare("UPDATE requests SET status='APPROVED' WHERE reference='COUNT-STOCK'").run();
    await db.prepare("UPDATE purchase_requests SET status='APPROVED' WHERE id=?").run(purchase.lastInsertRowid);
    await db.prepare("UPDATE payments SET status='APPROVED' WHERE purchase_request_id=?").run(purchase.lastInsertRowid);
    assert.equal((await dashboard()).awaitingApprovals, baseline);
  } finally {
    await db.close();
    await cleanup();
  }
});
