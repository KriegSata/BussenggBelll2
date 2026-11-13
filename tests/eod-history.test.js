const test = require('node:test');
const assert = require('node:assert/strict');
const { createTestDatabase } = require('./helpers/postgres');
const { installHistory, historyFor } = require('../src/eod-history');
let server, db, cleanup, baseUrl, today;
test.before(async () => {
  cleanup = await createTestDatabase();
  ({ server } = require('../src/server'));
  ({ db } = require('../src/db'));
  await require('../src/database/migrate').ready;
  today = (await db.prepare("SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date AS date").get()).date;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  if (db) await db.close();
  if (cleanup) await cleanup();
});
async function request(path, user, body, key) {
  const res = await fetch(baseUrl + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': user, ...(key ? { 'idempotency-key': key } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return { status: res.status, body: await res.json() };
}
function submission(date = today, service = 'LUNCH', text = 'Original') {
  return { date, service, payload: { clockIn: '08:00', clockOut: '17:00', spoiledFood: text, wasteNotes: 'Test reason' } };
}

test('corrections and reviews append immutable history; retries and stale reviewers cannot duplicate it', async () => {
  const stock = await db.prepare('SELECT * FROM stock_items ORDER BY id').all();
  const payments = await db.prepare('SELECT * FROM payments ORDER BY id').all();
  const body = submission();
  const first = await request('/api/eod', 'waiter-1', body, 'history-submit');
  assert.equal(first.status, 201);
  assert.deepEqual(await request('/api/eod', 'waiter-1', body, 'history-submit'), first);
  const id = first.body.report.id;
  const before = await historyFor(db, id);
  assert.equal(before.revisions.length, 1);
  const revision = before.revisions[0];
  assert.equal(revision.legacy_baseline, false);
  assert.equal(revision.report_snapshot.payload.spoiledFood, 'Original');
  assert.equal(revision.stock_snapshot.items[0].unit, stock[0].unit);
  assert.equal(revision.stock_snapshot.items[0].on_hand, stock[0].on_hand);
  assert.ok(Date.parse(revision.captured_at));
  const correction = { note: 'Fix description', revisionId: revision.id };
  const corrected = await request(`/api/eod/submissions/${id}/correction`, 'manager-1', correction, 'history-review');
  assert.equal(corrected.status, 200);
  assert.deepEqual(await request(`/api/eod/submissions/${id}/correction`, 'manager-1', correction, 'history-review'), corrected);
  assert.equal((await request('/api/eod', 'waiter-1', submission(today, 'LUNCH', 'Corrected'))).status, 200);
  assert.equal((await request(`/api/eod/submissions/${id}/review`, 'owner-1', { note: 'Stale', revisionId: revision.id })).status, 409);
  let history = await historyFor(db, id);
  assert.equal(history.revisions.length, 2);
  assert.deepEqual(history.revisions[1], revision);
  assert.equal(history.reviews.length, 1);
  assert.equal(history.reviews[0].revision_id, revision.id);
  assert.equal((await request(`/api/eod/submissions/${id}/review`, 'owner-1', { note: 'Accepted', revisionId: history.revisions[0].id })).status, 200);
  history = await historyFor(db, id);
  assert.equal(history.reviews.length, 2);
  for (const table of ['eod_report_revisions', 'eod_review_events']) {
    for (const sql of [`UPDATE ${table} SET id = id`, `DELETE FROM ${table}`, `TRUNCATE ${table} CASCADE`]) await assert.rejects(db.exec(sql), /immutable/);
  }
  assert.deepEqual(await db.prepare('SELECT * FROM stock_items ORDER BY id').all(), stock);
  assert.deepEqual(await db.prepare('SELECT * FROM payments ORDER BY id').all(), payments);
  const own = await request(`/api/eod?date=${today}&service=LUNCH`, 'waiter-1');
  assert.deepEqual(own.body.submission.history, history);
  assert.equal((await request(`/api/eod?date=${today}&service=LUNCH`, 'kitchen-1')).body.submission, null);
  assert.equal((await request('/api/eod/submissions', 'waiter-1')).status, 403);
  assert.deepEqual((await request('/api/eod/submissions', 'manager-1')).body.reports.find(r => r.id === id).history, history);
});

test('backdated and future reports never capture current balances', async () => {
  for (const date of ['2000-01-01', '2099-01-01']) {
    const result = await request('/api/eod', 'waiter-1', submission(date));
    assert.equal(result.status, 201);
    assert.equal((await historyFor(db, result.body.report.id)).revisions[0].stock_snapshot, null);
    const kitchen = await request(`/api/eod?date=${date}&service=LUNCH`, 'kitchen-1');
    assert.equal(kitchen.body.kitchen.balance_left, null);
    assert.equal(kitchen.body.kitchen.freezer_balance, null);
  }
});

test('later waste reversals and stock changes do not rewrite submitted snapshots', async () => {
  const waste = await request('/api/service-logs', 'waiter-1', { kind: 'LEFTOVER', decision: 'DISCARD', stockItemId: 1, kilos: 1, reason: 'Spoiled', service: 'CATERING' });
  assert.equal(waste.status, 201);
  const submitted = await request('/api/eod', 'waiter-1', { ...submission(today, 'CATERING'), spoilageLogIds: [waste.body.log.id] });
  assert.equal(submitted.status, 201);
  const id = submitted.body.report.id;
  const before = await historyFor(db, id);
  assert.equal(before.revisions[0].spoilage_snapshot[0].reversed, false);
  assert.equal((await request(`/api/custody/${waste.body.receipt.id}/undo`, 'waiter-1', {})).status, 200);
  await db.exec('UPDATE stock_items SET on_hand = on_hand + 1 WHERE id = 1');
  try {
    assert.deepEqual(await historyFor(db, id), before);
    const preview = await request(`/api/eod?date=${today}&service=CATERING`, 'waiter-1');
    assert.equal(preview.body.submission.spoilage[0].reversed, true);
    assert.equal(preview.body.submission.history.revisions[0].spoilage_snapshot[0].reversed, false);
  } finally { await db.exec('UPDATE stock_items SET on_hand = on_hand - 1 WHERE id = 1'); }
});

test('upgrade preserves legacy reports once without inventing balances or prior reviews', async () => {
  const report = await db.prepare(`INSERT INTO eod_reports (reference,submitted_by,role,report_date,service,payload,status,reviewer_id,reviewer_note,created_at,updated_at)
    VALUES ('LEGACY-HISTORY','kitchen-1','KITCHEN','2001-01-01','ALL','{"spoiledFood":"old text"}','CORRECTION_REQUESTED','manager-1','Old note',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING *`).get();
  await installHistory(db);
  await installHistory(db);
  assert.deepEqual(await db.prepare('SELECT * FROM eod_reports WHERE id = ?').get(report.id), report);
  const history = await historyFor(db, report.id);
  assert.equal(history.revisions.length, 1);
  assert.equal(history.revisions[0].legacy_baseline, true);
  assert.equal(history.revisions[0].stock_snapshot, null);
  assert.deepEqual(history.revisions[0].report_snapshot, report);
  assert.deepEqual(history.reviews, []);
});

test('failed revision or review insertion rolls back report, audit and retry key', async () => {
  await db.exec(`CREATE FUNCTION fail_history_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Injected history failure'; END $$;
    CREATE TRIGGER fail_revision BEFORE INSERT ON eod_report_revisions FOR EACH STATEMENT EXECUTE FUNCTION fail_history_insert();`);
  const auditCount = (await db.prepare('SELECT COUNT(*) AS count FROM audit_log').get()).count;
  try {
    assert.equal((await request('/api/eod', 'waiter-1', submission(today, 'DINNER'), 'rollback-history')).status, 500);
    assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM eod_reports WHERE service = 'DINNER'").get()).count, 0);
    assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM saved_submissions WHERE key = 'rollback-history'").get()).count, 0);
    assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM audit_log').get()).count, auditCount);
  } finally { await db.exec('DROP TRIGGER fail_revision ON eod_report_revisions'); }
  const saved = await request('/api/eod', 'waiter-1', submission(today, 'DINNER'), 'rollback-history');
  assert.equal(saved.status, 201);
  await db.exec('CREATE TRIGGER fail_review BEFORE INSERT ON eod_review_events FOR EACH STATEMENT EXECUTE FUNCTION fail_history_insert()');
  try {
    assert.equal((await request(`/api/eod/submissions/${saved.body.report.id}/review`, 'manager-1', { note: 'Accept' })).status, 500);
    assert.equal((await db.prepare('SELECT status FROM eod_reports WHERE id = ?').get(saved.body.report.id)).status, 'SUBMITTED');
    assert.deepEqual((await historyFor(db, saved.body.report.id)).reviews, []);
  } finally { await db.exec('DROP TRIGGER fail_review ON eod_review_events; DROP FUNCTION fail_history_insert()'); }
});
