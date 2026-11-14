const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { report } = require('../src/inventory-valuation');
const pricing = require('../src/price-history');
process.env.TONG_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tong-valuation-'));
let db, server, cleanup, base;
const date = '2001-01-01';
async function request(url, body, user = 'owner-1') {
  const response = await fetch(base + url, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-user-id': user }, body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, data: await response.json() };
}
test.before(async () => {
  cleanup = await require('./helpers/postgres').createTestDatabase();
  ({ db } = require('../src/db'));
  await require('../src/db').ready;
  ({ server } = require('../src/server'));
  await new Promise(resolve => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (db) await db.close();
  if (cleanup) await cleanup();
  fs.rmSync(process.env.TONG_DATA_DIR, { recursive: true, force: true });
});
test('startup installs price tables and seeds initial prices without duplicate history or overwriting free prices', async () => {
  const initial = await db.prepare('SELECT current_price FROM stock_items WHERE id=1').get();
  assert.equal(initial.current_price, 350);
  const before = await db.prepare('SELECT COUNT(*) AS count FROM item_price_history').get();
  await pricing.install(db); await pricing.seed(db);
  assert.deepEqual(await db.prepare('SELECT COUNT(*) AS count FROM item_price_history').get(), before);
  await db.prepare('UPDATE stock_items SET current_price=0, price_updated_at=CURRENT_TIMESTAMP WHERE id=1').run();
  await pricing.install(db); await pricing.seed(db);
  assert.equal((await db.prepare('SELECT current_price FROM stock_items WHERE id=1').get()).current_price, 0);
});
test('manual price correction compares current price, requires a note and writes history; rejected input leaves prices unchanged', async () => {
  const item = { action: 'edit', id: 1, name: 'Shrimp', category: 'raw food', unit: 'kg', onHand: 30, reorderPoint: 10, usualPrice: 350 };
  assert.equal((await request('/api/inventory/manage', item)).status, 400);
  assert.equal((await db.prepare('SELECT current_price FROM stock_items WHERE id=1').get()).current_price, 0);
  assert.equal((await request('/api/inventory/manage', { ...item, priceNote: 'Correct accidental free price' })).status, 200);
  const history = await db.prepare('SELECT * FROM item_price_history WHERE stock_item_id=1 ORDER BY id DESC LIMIT 1').get();
  assert.equal(history.price, 350); assert.equal(history.note, 'Correct accidental free price'); assert.equal(history.source, 'MANUAL');
  assert.equal((await request('/api/inventory/manage', { ...item, usualPrice: '1.234', priceNote: 'Invalid' })).status, 400);
  assert.equal((await request('/api/inventory/manage', { ...item, usualPrice: -1, priceNote: 'Invalid' })).status, 400);
});
test('new raw stock records initial price, including zero; history is append-only', async () => {
  const created = await request('/api/inventory/manage', { action: 'add', name: 'Free sample', category: 'raw food', unit: 'kg', onHand: 0, reorderPoint: 0, usualPrice: 0 });
  assert.equal(created.status, 200);
  const history = await db.prepare('SELECT * FROM item_price_history WHERE stock_item_id=?').get(created.data.item.id);
  assert.equal(history.price, 0); assert.equal(history.note, 'Initial inventory price');
  await assert.rejects(() => db.prepare('UPDATE item_price_history SET price=1 WHERE id=?').run(history.id), /append-only/);
  await assert.rejects(() => db.prepare('DELETE FROM item_price_history WHERE id=?').run(history.id), /append-only/);
});
test('history insertion failure rolls back both usual and current prices', async () => {
  await db.exec(`CREATE FUNCTION fail_manual_price() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.note = 'Injected failure' THEN RAISE EXCEPTION 'Injected price history failure'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER fail_manual_price BEFORE INSERT ON item_price_history FOR EACH ROW EXECUTE FUNCTION fail_manual_price()`);
  try {
    const before = await db.prepare('SELECT usual_price,current_price,price_updated_at FROM stock_items WHERE id=1').get();
    const result = await request('/api/inventory/manage', { action: 'edit', id: 1, name: 'Shrimp', category: 'raw food', unit: 'kg', onHand: 30, reorderPoint: 10, usualPrice: 351, priceNote: 'Injected failure' });
    assert.equal(result.status, 400);
    assert.deepEqual(await db.prepare('SELECT usual_price,current_price,price_updated_at FROM stock_items WHERE id=1').get(), before);
  } finally { await db.exec('DROP TRIGGER fail_manual_price ON item_price_history; DROP FUNCTION fail_manual_price()'); }
});
test('valuation rejects unauthorized roles, invalid dates, unavailable history and future dates', async () => {
  const route = '/api/reports/inventory-valuation?date=2001-01-01&from=2001-01-01&to=2001-01-01';
  assert.equal((await request(route, null, 'waiter-1')).status, 403);
  assert.equal((await request(route)).status, 400);
  for (const [day, from, to] of [['2001-02-30', date, date], [date, '2001-01-02', date], ['2999-01-01', date, '2999-01-01']]) {
    await assert.rejects(() => report(db, day, from, to), error => error.status === 400);
  }
});
test('historical stock unwinds later deliveries, cooking, and reversals and applies the price at that date', async () => {
  await db.prepare("UPDATE settings SET value=? WHERE key='inventory_valuation_started'").run(date);
  const stock = await db.prepare("INSERT INTO stock_items (name,category,on_hand,usual_price,current_price) VALUES ('Historical fixture','raw food',12,999,999)").run();
  const id = stock.lastInsertRowid;
  await db.prepare("INSERT INTO item_price_history (stock_item_id,price,effective_date,source,changed_by,created_at) VALUES (?,10,?,'MANUAL','owner-1',?)").run(id, date, date);
  await db.prepare("INSERT INTO item_price_history (stock_item_id,price,effective_date,source,changed_by,created_at) VALUES (?,20,'2001-01-02','MANUAL','owner-1','2001-01-02')").run(id);
  await db.prepare("INSERT INTO inventory_ledger (stock_item_id,action,kilos,reference,actor_id,created_at) VALUES (?,'RECEIPT_ACCEPTED',4,'DR-TEST','owner-1','2001-01-02')").run(id);
  await db.prepare("INSERT INTO batches (reference,stock_item_id,raw_kilos,cooked_kilos,service,created_by,created_at) VALUES ('BATCH-TEST',?,2,2,'LUNCH','owner-1','2001-01-02')").run(id);
  const receipt = await db.prepare("INSERT INTO custody_receipts (receipt_number,source_type,source_reference,action,actor_id,actor_role,station,device_id,created_at) VALUES ('REC-TEST','BATCH','BATCH-TEST','COOKED','owner-1','OWNER','test','test','2001-01-02')").run();
  await db.prepare("INSERT INTO reversals (receipt_id,created_at) VALUES (?,'2001-01-03')").run(receipt.id);
  const result = await report(db, date, date, date);
  const item = result.items.find(item => item.id === id);
  assert.equal(item.kilos, 8); assert.equal(item.price, 10); assert.equal(item.value, 80);
  assert.equal((await report(db, '2001-01-02', date, '2001-01-02')).items.find(item => item.id === id).kilos, 10);
  assert.equal((await report(db, '2001-01-02', '2001-01-02', '2001-01-02')).usageTotal, 40);
  assert.equal((await report(db, '2001-01-03', '2001-01-02', '2001-01-03')).usageTotal, 0);
});
test('unknown historical prices stay unknown after usual price edits; usage is valued from dated history', async () => {
  const stock = await db.prepare("INSERT INTO stock_items (name,category,on_hand,usual_price) VALUES ('Unknown fixture','raw food',2,999)").run();
  let result = await report(db, date, date, date);
  assert.equal(result.items.find(item => item.id === stock.id).value, null);
  assert.ok(result.missingPrices > 0);
  await db.prepare('UPDATE stock_items SET usual_price=0 WHERE id=?').run(stock.id);
  await pricing.seed(db);
  assert.equal(await db.prepare('SELECT id FROM item_price_history WHERE stock_item_id=?').get(stock.id), undefined);
  await db.prepare('UPDATE stock_items SET usual_price=1234 WHERE id=?').run(stock.id);
  result = await report(db, date, date, date);
  assert.equal(result.items.find(item => item.id === stock.id).price, null);
  await db.prepare("INSERT INTO item_price_history (stock_item_id,price,effective_date,source,changed_by,created_at) VALUES (?,5,?,'MANUAL','owner-1',?)").run(stock.id, date, date);
  await db.prepare("INSERT INTO batches (reference,stock_item_id,raw_kilos,cooked_kilos,service,created_by,created_at) VALUES ('USAGE-TEST',?,2,2,'LUNCH','owner-1',?)").run(stock.id, date);
  result = await report(db, date, date, date);
  assert.equal(result.usageTotal, 10);
  const takeout = await db.prepare("INSERT INTO takeout_items (name,kind,unit,created_at,updated_at) VALUES ('Valuation takeout','Bilao','bilao',?,?)").run(date, date);
  await db.prepare("INSERT INTO takeout_movements (takeout_item_id,action,quantity,unit,raw_stock_item_id,raw_kilos,actor_id,created_at) VALUES (?,'PREPARE',1,'bilao',?,3,'owner-1',?)").run(takeout.id, stock.id, date);
  result = await report(db, date, date, date);
  assert.equal(result.usageTotal, 25);
});
