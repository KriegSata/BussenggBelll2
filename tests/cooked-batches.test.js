const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { listCookedBatches, displayCookedBatch } = require('../src/cooked-batches');

function database(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(`CREATE TABLE stock_items (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE batches (id INTEGER PRIMARY KEY, reference TEXT, stock_item_id INTEGER, cooked_kilos REAL, freezer_kilos REAL, service TEXT, created_at TEXT, dish_id INTEGER);
    CREATE TABLE service_logs (id INTEGER PRIMARY KEY, kind TEXT, stock_item_id INTEGER, kilos REAL, service TEXT, actor_id TEXT, created_at TEXT, batch_id INTEGER);
    CREATE TABLE custody_receipts (id INTEGER PRIMARY KEY, source_type TEXT, source_reference TEXT);
    CREATE TABLE reversals (receipt_id INTEGER PRIMARY KEY);
    INSERT INTO stock_items VALUES (1, 'Shrimp');
    INSERT INTO batches VALUES (1, 'BATCH-1', 1, 10, 2, 'LUNCH', '2026-10-21', NULL);`);
  const db = { prepare(sql) {
    // SQLite exercises the query with PostgreSQL's numeric casts removed.
    const statement = sqlite.prepare(sql.replaceAll('::numeric', '').replace(/\(placed.created_at AT TIME ZONE 'Asia\/Manila'\)::date/g, "date(placed.created_at, '+8 hours')").replaceAll('::date', ''));
    return { get: async (...args) => statement.get(...args), all: async (...args) => statement.all(...args), run: async (...args) => ({ lastInsertRowid: Number(statement.run(...args).lastInsertRowid) }) };
  } };
  return { db, sqlite };
}

test('partial and full displays retain cooked input and move standby into cumulative display', async t => {
  const { db } = database(t);
  let batch = (await listCookedBatches(db))[0];
  assert.deepEqual([batch.cooked, batch.freezer, batch.display, batch.standby], [10, 2, 0, 8]);
  assert.equal((await displayCookedBatch(db, 1, 3, 'waiter-1', '2026-10-21')).kind, 'DISPLAY');
  batch = (await listCookedBatches(db))[0];
  assert.deepEqual([batch.display, batch.standby], [3, 5]);
  assert.equal((await displayCookedBatch(db, 1, 5, 'waiter-1', '2026-10-21')).kind, 'REFILL');
  batch = (await listCookedBatches(db))[0];
  assert.deepEqual([batch.cooked, batch.display, batch.standby, batch.freezer], [10, 8, 0, 2]);
  await assert.rejects(displayCookedBatch(db, 1, 0.1, 'waiter-1', '2026-10-21'), /exceed/);
});

test('undo restores standby, undone cooking disappears, and legacy logs stay unattributed', async t => {
  const { db, sqlite } = database(t);
  sqlite.exec("INSERT INTO service_logs (kind, stock_item_id, kilos) VALUES ('DISPLAY', 1, 99)");
  const entry = await displayCookedBatch(db, 1, 2, 'waiter-1', '2026-10-21');
  sqlite.exec(`INSERT INTO custody_receipts VALUES (1, 'SERVICE_LOG', 'SERVICE-${entry.logId}'); INSERT INTO reversals VALUES (1);`);
  assert.equal((await listCookedBatches(db))[0].standby, 8);
  sqlite.exec("INSERT INTO custody_receipts VALUES (2, 'BATCH', 'BATCH-1'); INSERT INTO reversals VALUES (2);");
  assert.equal((await listCookedBatches(db)).length, 0);
  await assert.rejects(displayCookedBatch(db, 1, 1, 'waiter-1', '2026-10-21'), /active cooked batch/);
});

test('invalid, stale, and overflowing displays never write service entries', async t => {
  const { db, sqlite } = database(t);
  for (const amount of ['', null, false, 0, -1, 'abc', Infinity, 8.1]) {
    await assert.rejects(displayCookedBatch(db, 1, amount, 'waiter-1', '2026-10-21'));
  }
  await assert.rejects(displayCookedBatch(db, 99, 1, 'waiter-1', '2026-10-21'));
  await assert.rejects(displayCookedBatch(db, 1.5, 1, 'waiter-1', '2026-10-21'));
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM service_logs').get().count, 0);
});

test('a second batch of the same prepared dish refills; a new service or Manila date displays', async t => {
  const {db,sqlite}=database(t);
  sqlite.exec(`INSERT INTO stock_items VALUES (2, 'Prepared dish');
    UPDATE batches SET dish_id=2 WHERE id=1;
    INSERT INTO batches VALUES (2,'BATCH-2',1,10,0,'LUNCH','2026-10-21',2);
    INSERT INTO batches VALUES (3,'BATCH-3',1,10,0,'DINNER','2026-10-21',2);`);
  assert.equal((await displayCookedBatch(db,1,2,'waiter-1','2026-10-21T04:00:00Z')).kind,'DISPLAY');
  assert.equal((await displayCookedBatch(db,2,3,'waiter-2','2026-10-21T05:00:00Z')).kind,'REFILL');
  assert.equal((await listCookedBatches(db)).find(b=>b.id===2).standby,7);
  assert.equal((await displayCookedBatch(db,3,1,'waiter-1','2026-10-21T10:00:00Z')).kind,'DISPLAY');
  assert.equal((await displayCookedBatch(db,2,1,'waiter-1','2026-10-21T16:00:00Z')).kind,'DISPLAY');
});

test('undoing a refill restores standby; undoing the initial display permits another display',async t=>{
  const {db,sqlite}=database(t);
  const first=await displayCookedBatch(db,1,2,'waiter-1','2026-10-21');
  const refill=await displayCookedBatch(db,1,1,'waiter-1','2026-10-21');
  sqlite.exec(`INSERT INTO custody_receipts VALUES (1,'SERVICE_LOG','SERVICE-${refill.logId}'); INSERT INTO reversals VALUES (1);`);
  assert.equal((await listCookedBatches(db))[0].standby,6);
  assert.equal((await displayCookedBatch(db,1,1,'waiter-1','2026-10-21')).kind,'REFILL');
  sqlite.exec(`INSERT INTO custody_receipts VALUES (2,'SERVICE_LOG','SERVICE-${first.logId}'); INSERT INTO reversals VALUES (2);`);
  assert.equal((await displayCookedBatch(db,1,1,'waiter-1','2026-10-21')).kind,'DISPLAY');
});

test('batch choices and preview switch to Refill after a dish has been displayed',async t=>{
  const {db}=database(t);
  await displayCookedBatch(db,1,1,'waiter-1',new Date().toISOString());
  assert.equal((await listCookedBatches(db))[0].hasDisplay,1);
  const source=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');
  const nodes=new Map();
  const node=selector=>{if(!nodes.has(selector))nodes.set(selector,{value:'',textContent:''});return nodes.get(selector);};
  const context=vm.createContext({$:node,availableHints(){},document:{getElementById:()=>({})},forms:{display:'display-form'},kg:n=>`${n} kg`,state:{}});
  vm.runInContext(source.slice(source.indexOf('let cookedBatches ='),source.indexOf('async function setTask(')),context);
  vm.runInContext('cookedBatches=[{id:1,cooked:10,display:3,standby:5,freezer:2,hasDisplay:true}]',context);
  node('#display-batch').value='1';node('#display-kilos').value='2';context.updateSummary('display');
  assert.equal(node('#display-form h3').textContent,'Refill cooked food');
  assert.equal(node('#display-form button[type=submit]').textContent,'Save refill');
});

test('a cooked batch shows its prepared dish while retaining its separate raw material link', async t => {
  const { db, sqlite } = database(t);
  sqlite.exec("INSERT INTO stock_items VALUES (2, 'Grilled Tuna Panga'); UPDATE batches SET dish_id = 2 WHERE id = 1;");
  const batch = (await listCookedBatches(db))[0];
  assert.equal(batch.name, 'Grilled Tuna Panga');
  assert.equal(batch.stockItemId, 1);
  assert.equal(batch.dishId, 2);
  const entry = await displayCookedBatch(db, 1, 2, 'waiter-1', '2026-10-21');
  assert.equal(sqlite.prepare('SELECT stock_item_id FROM service_logs WHERE id = ?').get(entry.logId).stock_item_id, 2);
});

test('waiter preview validates the selected batch and shows display and remaining standby', () => {
  const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { value: '', textContent: '' });
    return nodes.get(selector);
  };
  const context = vm.createContext({ $: node, availableHints() {}, document: { getElementById: () => ({}) }, forms: { display: 'display-form' }, kg: n => `${n} kg`, state: {} });
  vm.runInContext(source.slice(source.indexOf('let cookedBatches ='), source.indexOf('async function setTask(')), context);
  vm.runInContext('cookedBatches = [{ id: 1, cooked: 10, display: 3, standby: 5, freezer: 2 }]', context);
  node('#display-batch').value = '1';
  node('#display-kilos').value = '2';
  assert.equal(context.displayAllocation().valid, true);
  context.updateSummary('display');
  assert.match(node('.entry-summary').textContent, /Total sent to service: 5 kg.*Standby: 3 kg.*Valid: Yes/);
  for (const value of ['', '6', '-1', 'NaN']) {
    node('#display-kilos').value = value;
    assert.equal(context.displayAllocation().valid, false);
  }
});

test('an older server missing the cooked-batches route gives restart guidance without failing stock refresh', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { value: '', innerHTML: '', textContent: '' });
    return nodes.get(selector);
  };
  let available;
  let fail = true;
  const context = vm.createContext({
    state: { user: { id: 'waiter-1' } }, $: node,
    api: async () => { if (fail) throw Object.assign(new Error('API route not found.'), { status: 404 }); return { batches: [] }; },
    store: { get: () => ({}) }, key: () => 'display-draft', updateSummary() {},
    lockForm: () => { available = vm.runInContext('cookedBatchesAvailable', context); }
  });
  vm.runInContext(source.slice(source.indexOf('let cookedBatches ='), source.indexOf('function updateSummary(')), context);
  await context.loadCookedBatches();
  assert.match(node('#cooked-batches').textContent, /Restart the Tong server/);
  assert.equal(available, false);
  fail = false;
  await context.loadCookedBatches();
  assert.equal(available, true);
  assert.match(node('#cooked-batches').innerHTML, /No cooked batches yet/);
});
