const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.TONG_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tong-handoff-'));
let server, db, cleanup, base, counter = 0;
async function request(url, body, user = 'owner-1', key) {
  const response = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-user-id': user, ...(key ? { 'idempotency-key': key } : {}) }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}
async function item() { return (await db.prepare("INSERT INTO stock_items (name,category) VALUES (?,'raw food')").run(`Handoff fixture ${++counter}`)).id; }
const refill = (id, kilos, user, service = 'LUNCH', key) => request('/api/service-logs', { stockItemId: id, kilos, kind: 'REFILL', service }, user, key);
const rows = id => db.prepare('SELECT * FROM kitchen_handoff_reconciliations WHERE stock_item_id=? ORDER BY id').all(id);
test.before(async () => {
  cleanup = await require('./helpers/postgres').createTestDatabase();
  ({ db } = require('../src/db')); await require('../src/db').ready;
  ({ server } = require('../src/server')); await new Promise(resolve => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (db) await db.close(); if (cleanup) await cleanup();
  fs.rmSync(process.env.TONG_DATA_DIR, { recursive: true, force: true });
});
test('kitchen release and waiter receipt produce cumulative totals, saved receipt details and discrepancy audit', async () => {
  const id = await item();
  assert.equal((await refill(id, 10, 'kitchen-1')).status, 201);
  const received = await refill(id, 9, 'waiter-1');
  assert.equal(received.status, 201);
  assert.equal(received.body.handoff.releasedKilos, 10); assert.equal(received.body.handoff.receivedKilos, 9); assert.equal(received.body.handoff.discrepancyKilos, 1);
  const receipt = await db.prepare('SELECT condition FROM custody_receipts WHERE id=?').get(received.body.receipt.id);
  assert.match(receipt.condition, /discrepancy 1 kg/);
  assert.equal((await rows(id)).length, 2);
  assert.ok(await db.prepare("SELECT id FROM audit_log WHERE action='KITCHEN_WAITER_HANDOFF_DISCREPANCY' AND entity_id=?").get(String(id)));
  const matched = await refill(id, 1, 'waiter-1');
  assert.equal(matched.body.handoff.discrepancyKilos, 0);
  assert.equal((await refill(id, 0.125, 'waiter-1')).body.handoff.discrepancyKilos, -0.125);
});
test('totals isolate items, services, non-refill events, and non-participant roles', async () => {
  const id = await item(), other = await item();
  await refill(other, 100, 'kitchen-1'); await refill(id, 50, 'kitchen-1', 'DINNER');
  for (const user of ['owner-1', 'manager-1']) assert.equal((await refill(id, 20, user)).body.handoff, null);
  await request('/api/service-logs', { stockItemId: id, kilos: 30, kind: 'FREEZER_OUT', service: 'LUNCH' }, 'kitchen-1');
  const result = await refill(id, 2, 'waiter-1');
  assert.equal(result.body.handoff.releasedKilos, 0); assert.equal(result.body.handoff.receivedKilos, 2);
  assert.equal((await refill(id, 1, 'accountant-1')).status, 403);
});
test('Manila midnight boundary excludes the previous day, independent of UTC date', async () => {
  const id = await item();
  await db.prepare(`INSERT INTO service_logs (kind,stock_item_id,kilos,service,actor_id,created_at)
    VALUES ('REFILL',?,100,'LUNCH','kitchen-1', date_trunc('day', statement_timestamp() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila' - interval '1 second'),
    ('REFILL',?,5,'LUNCH','kitchen-1', date_trunc('day', statement_timestamp() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila')`).run(id, id);
  const result = await refill(id, 5, 'waiter-1');
  assert.equal(result.body.handoff.releasedKilos, 5); assert.equal(result.body.handoff.discrepancyKilos, 0);
});
test('keyed retries and concurrent posts do not duplicate or lose reconciliation entries', async () => {
  const id = await item();
  const first = await refill(id, 10, 'kitchen-1', 'LUNCH', 'kitchen-release');
  const retry = await refill(id, 10, 'kitchen-1', 'LUNCH', 'kitchen-release');
  assert.deepEqual(retry.body, first.body); assert.equal((await rows(id)).length, 1);
  const results = await Promise.all([refill(id, 4, 'waiter-1', 'LUNCH', 'waiter-first'), refill(id, 6, 'waiter-1', 'LUNCH', 'waiter-second')]);
  assert.ok(results.every(result => result.status === 201));
  const last = (await rows(id)).at(-1);
  assert.equal(last.released_kilos, 10); assert.equal(last.received_kilos, 10); assert.equal(last.discrepancy_kilos, 0);
});
test('undo recalculates totals, retains the original receipt and cannot be applied twice', async () => {
  const id = await item();
  const kitchen = await refill(id, 10, 'kitchen-1'); const waiter = await refill(id, 9, 'waiter-1');
  const path = `/api/custody/${waiter.body.receipt.id}/undo`;
  const result = await request(path, {}, 'owner-1', 'undo-handoff'); assert.equal(result.status, 200);
  let last = (await rows(id)).at(-1); assert.equal(last.received_kilos, 0); assert.equal(last.discrepancy_kilos, 10);
  assert.equal((await request(path, {}, 'owner-1', 'undo-handoff')).status, 200);
  assert.equal((await rows(id)).length, 3);
  assert.equal((await request(path, {})).status, 409);
  assert.equal((await request(`/api/custody/${kitchen.body.receipt.id}/undo`, {})).status, 200);
  last = (await rows(id)).at(-1); assert.equal(last.released_kilos, 0); assert.equal(last.discrepancy_kilos, 0);
  assert.match((await db.prepare('SELECT condition FROM custody_receipts WHERE id=?').get(waiter.body.receipt.id)).condition, /Waiter received 9 kg/);
});
test('failed reconciliation rolls back the service log, receipt and retry key', async () => {
  const id = await item();
  await db.exec(`CREATE FUNCTION fail_handoff() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Injected handoff failure'; END $$;
    CREATE TRIGGER fail_handoff BEFORE INSERT ON kitchen_handoff_reconciliations FOR EACH STATEMENT EXECUTE FUNCTION fail_handoff()`);
  try {
    for (const key of [undefined, 'rollback-handoff']) {
      assert.equal((await refill(id, 2, 'kitchen-1', 'LUNCH', key)).status, 500);
      assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM service_logs WHERE stock_item_id=?').get(id)).n, 0);
      assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM custody_receipts WHERE items_json::jsonb @> ?::jsonb').get(JSON.stringify([{stockItemId:id}]))).n, 0);
    }
  } finally { await db.exec('DROP TRIGGER fail_handoff ON kitchen_handoff_reconciliations; DROP FUNCTION fail_handoff()'); }
  assert.equal((await refill(id, 2, 'kitchen-1', 'LUNCH', 'rollback-handoff')).status, 201);
});
