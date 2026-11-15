const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createTestDatabase } = require('./helpers/postgres');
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
async function request(path, user = 'waiter-1', body, key) {
  const response = await fetch(baseUrl + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': user, ...(key ? { 'idempotency-key': key } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return { status: response.status, body: await response.json() };
}
async function waste(user = 'waiter-1', service = 'LUNCH', extra = {}) {
  const result = await request('/api/service-logs', user, { kind: 'LEFTOVER', decision: 'DISCARD', stockItemId: 1, kilos: 2.5, reason: 'Spoiled during service', service, ...extra });
  assert.equal(result.status, 201);
  return result.body;
}
const payload = () => ({ clockIn: '08:00', clockOut: '17:00', spoiledFood: 'Legacy description', wasteNotes: 'Legacy reason' });
const submission = (ids, service = 'LUNCH', extra = {}) => ({ date: today, service, payload: payload(), ...(ids === undefined ? {} : { spoilageLogIds: ids }), ...extra });
const summary = (service = 'LUNCH', user = 'waiter-1') => request(`/api/eod?date=${today}&service=${service}`, user);
const review = (id, action = 'correction') => request(`/api/eod/submissions/${id}/${action}`, 'manager-1', { note: 'Check selected waste logs' });

test('eligible spoilage is scoped to station, Manila date, service, discard kind and reversal state', async () => {
  const valid = await waste();
  const otherStation = await waste('kitchen-1');
  const dinner = await waste('waiter-1', 'DINNER');
  const display = await waste('waiter-1', 'LUNCH', { kind: 'DISPLAY', decision: '' });
  const reuse = await waste('waiter-1', 'LUNCH', { decision: 'REUSE' });
  const previousDay = await waste();
  await db.prepare("UPDATE service_logs SET created_at = (?::date AT TIME ZONE 'Asia/Manila') - INTERVAL '1 second' WHERE id = ?").run(today, previousDay.log.id);
  const reversed = await waste();
  assert.equal((await request(`/api/custody/${reversed.receipt.id}/undo`, 'waiter-1', {})).status, 200);
  const rows = (await summary()).body.spoilageOptions;
  assert.ok(rows.some(row => row.service_log_id === valid.log.id));
  for (const entry of [otherStation, dinner, display, reuse, previousDay, reversed]) assert.ok(!rows.some(row => row.service_log_id === entry.log.id));
  assert.ok((await summary('ALL')).body.spoilageOptions.some(row => row.service_log_id === dinner.log.id));
  assert.deepEqual((await summary('ALL', 'accountant-1')).body.spoilageOptions, []);
  for (const entry of [otherStation, dinner, display, reuse, previousDay, reversed]) {
    assert.equal((await request('/api/eod', 'waiter-1', submission([entry.log.id]))).status, 409);
  }
  for (const ids of [[valid.log.id, valid.log.id], ['1'], [0], [-1], [1.5], [2147483648], null, {}, [{ id: valid.log.id, kilos: 99 }]]) {
    assert.equal((await request('/api/eod', 'waiter-1', submission(ids))).status, 400);
  }
  assert.equal((await request('/api/eod', 'accountant-1', submission([valid.log.id]))).status, 403);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM eod_reports').get()).count, 0);
});

test('EOD links trusted quantities with atomic keyed retries and never adds to waste totals or stock', async () => {
  const entry = await waste();
  const before = (await request('/api/reports/waste?period=daily', 'owner-1')).body.totalWaste;
  const stock = await db.prepare('SELECT on_hand, reserved, freezer FROM stock_items WHERE id = 1').get();
  const body = submission([entry.log.id]);
  body.payload.spoilage = [{ service_log_id: entry.log.id, kilos: 999, reason: 'forged' }];
  const [first, replay] = await Promise.all([request('/api/eod', 'waiter-1', body, 'eod-waste-retry'), request('/api/eod', 'waiter-1', body, 'eod-waste-retry')]);
  assert.equal(first.status, 201);
  assert.deepEqual(first, replay);
  const row = first.body.report.spoilage[0];
  assert.equal(row.service_log_id, entry.log.id);
  assert.equal(row.kilos, 2.5);
  assert.equal(row.reason, 'Spoiled during service');
  assert.equal(first.body.report.payload.spoiledFood, 'Legacy description');
  assert.equal(Object.hasOwn(first.body.report.payload, 'spoilage'), false);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM eod_spoilage_entries WHERE eod_report_id = ?').get(first.body.report.id)).count, 1);
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action = 'EOD_SUBMITTED' AND entity_id = ?").get(String(first.body.report.id))).count, 1);
  assert.equal((await request('/api/eod', 'waiter-1', body, 'different-key')).status, 409);
  assert.equal((await request('/api/eod', 'waiter-1', { ...body, spoilageLogIds: [] }, 'eod-waste-retry')).status, 409);
  assert.equal((await request('/api/eod', 'waiter-1', submission([entry.log.id], 'ALL'))).status, 201);
  assert.equal((await request('/api/reports/waste?period=daily', 'owner-1')).body.totalWaste, before);
  assert.deepEqual(await db.prepare('SELECT on_hand, reserved, freezer FROM stock_items WHERE id = 1').get(), stock);
  const inbox = await request('/api/eod/submissions', 'manager-1');
  assert.equal(inbox.body.reports.find(report => report.id === first.body.report.id).spoilage[0].kilos, 2.5);
  assert.equal((await summary()).body.submission.spoilage[0].source_reference, `SERVICE-${entry.log.id}`);
  assert.equal((await request(`/api/custody/${entry.receipt.id}/undo`, 'waiter-1', {})).status, 200);
  assert.equal((await summary()).body.submission.spoilage[0].reversed, true);
  assert.equal((await request('/api/reports/waste?period=daily', 'owner-1')).body.totalWaste, before - 2.5);
  assert.equal((await review(first.body.report.id)).status, 200);
  assert.equal((await request('/api/eod', 'waiter-1', submission([entry.log.id]))).status, 409);
  assert.equal((await summary()).body.submission.status, 'CORRECTION_REQUESTED');
  const corrected = await request('/api/eod', 'waiter-1', submission([]));
  assert.equal(corrected.status, 200);
  assert.deepEqual(corrected.body.report.spoilage, []);
  assert.equal(corrected.body.report.payload.spoiledFood, 'Legacy description');
});

test('corrections preserve selections for older clients and can replace or clear them explicitly', async () => {
  const first = await waste('kitchen-1', 'DINNER');
  const second = await waste('kitchen-1', 'DINNER', { kilos: 1 });
  const initial = await request('/api/eod', 'kitchen-1', submission([first.log.id], 'DINNER'));
  assert.equal(initial.status, 201);
  const id = initial.body.report.id;
  await review(id);
  const legacy = await request('/api/eod', 'kitchen-1', submission(undefined, 'DINNER'));
  assert.equal(legacy.status, 200);
  assert.equal(legacy.body.report.spoilage[0].service_log_id, first.log.id);
  await review(id);
  const replaced = await request('/api/eod', 'kitchen-1', submission([second.log.id], 'DINNER'));
  assert.equal(replaced.status, 200);
  assert.deepEqual(replaced.body.report.spoilage.map(row => row.service_log_id), [second.log.id]);
  await review(id);
  assert.deepEqual((await request('/api/eod', 'kitchen-1', submission([], 'DINNER'))).body.report.spoilage, []);
});

test('an insert failure rolls back report, links, audit and retry key, including during correction', async () => {
  const first = await waste('kitchen-1', 'CATERING');
  const second = await waste('kitchen-1', 'CATERING');
  const body = submission([first.log.id, second.log.id], 'CATERING');
  await db.exec(`CREATE FUNCTION fail_spoilage_insert() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.service_log_id = ${second.log.id} THEN RAISE EXCEPTION 'Injected spoilage failure'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER test_spoilage_failure BEFORE INSERT ON eod_spoilage_entries FOR EACH ROW EXECUTE FUNCTION fail_spoilage_insert();`);
  try {
    assert.equal((await request('/api/eod', 'kitchen-1', body, 'failed-spoilage')).status, 500);
    assert.equal((await summary('CATERING', 'kitchen-1')).body.submission, null);
    assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM saved_submissions WHERE key = ?').get('failed-spoilage')).count, 0);
    const initial = await request('/api/eod', 'kitchen-1', submission([first.log.id], 'CATERING'));
    assert.equal(initial.status, 201);
    await review(initial.body.report.id);
    const before = (await summary('CATERING', 'kitchen-1')).body.submission;
    assert.equal((await request('/api/eod', 'kitchen-1', body)).status, 500);
    assert.deepEqual((await summary('CATERING', 'kitchen-1')).body.submission, before);
    assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action = 'EOD_RESUBMITTED' AND entity_id = ?").get(String(before.id))).count, 0);
  } finally { await db.exec('DROP TRIGGER test_spoilage_failure ON eod_spoilage_entries; DROP FUNCTION fail_spoilage_insert();'); }
  assert.equal((await request('/api/eod', 'kitchen-1', body, 'failed-spoilage')).status, 200);
});

test('startup adds spoilage links to a pre-phase-3 database without rewriting legacy reports', async () => {
  const legacy = await request('/api/eod', 'waiter-1', submission(undefined, 'DINNER', { date: '2001-01-01' }));
  assert.equal(legacy.status, 201);
  const before = await db.prepare('SELECT * FROM eod_reports ORDER BY id').all();
  // This database belongs only to this test file; simulate the schema before the additive migration.
  await db.exec('DROP TABLE eod_spoilage_entries');
  const runStartup = () => execFileSync(process.execPath, ['-e', "const {db}=require('./src/db'); const {ready}=require('./src/database/migrate'); ready.then(()=>db.close()).catch(e=>{console.error(e);process.exit(1)});"], {
    cwd: require('node:path').join(__dirname, '..'), env: process.env, encoding: 'utf8', timeout: 15000
  });
  runStartup();
  runStartup();
  assert.deepEqual(await db.prepare('SELECT * FROM eod_reports ORDER BY id').all(), before);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM eod_spoilage_entries').get()).count, 0);
  const historical = await request('/api/eod?date=2001-01-01&service=DINNER');
  assert.equal(historical.body.submission.payload.spoiledFood, 'Legacy description');
  assert.deepEqual(historical.body.submission.spoilage, []);
});
