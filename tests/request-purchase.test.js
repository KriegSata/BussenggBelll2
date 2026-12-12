const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {ensureRequestPurchase}=require('../src/request-purchase');
const {pending}=require('../src/delivery-orders');
function fixture(t){
  const sqlite=new DatabaseSync(':memory:');sqlite.function('btrim',value=>String(value).trim());t.after(()=>sqlite.close());
  sqlite.exec(`CREATE TABLE requests(id INTEGER PRIMARY KEY,reference TEXT,status TEXT,replenishment_stock_item_id INTEGER,approved_by TEXT,approved_at TEXT,requested_by TEXT,supplier_id INTEGER);
    CREATE TABLE request_items(request_id INTEGER,stock_item_id INTEGER,kilos REAL,unit_price REAL);
    CREATE TABLE suppliers(id INTEGER PRIMARY KEY,name TEXT,active INTEGER DEFAULT 1,source_type TEXT DEFAULT 'SUPPLIER',category TEXT);
    CREATE TABLE stock_items(id INTEGER PRIMARY KEY,name TEXT,category TEXT,unit TEXT);
    CREATE TABLE purchase_requests(id INTEGER PRIMARY KEY,reference TEXT,request_id INTEGER,supplier_id INTEGER,status TEXT,total_estimate REAL,prepared_by TEXT,approved_by TEXT,created_at TEXT,approved_at TEXT);
    CREATE TABLE purchase_items(purchase_request_id INTEGER,stock_item_id INTEGER,kilos REAL,estimated_price REAL);
    CREATE TABLE deliveries(id INTEGER,purchase_request_id INTEGER,status TEXT,reference TEXT);
    CREATE TABLE delivery_items(delivery_id INTEGER,stock_item_id INTEGER,accepted_kilos REAL);
    CREATE TABLE custody_receipts(id INTEGER,source_type TEXT,source_reference TEXT);
    CREATE TABLE reversals(receipt_id INTEGER);
    INSERT INTO requests VALUES(1,'RF-1','APPROVED',NULL,'owner-1','2026-12-12','owner-1',1);
    INSERT INTO request_items VALUES(1,1,5,100);
    INSERT INTO suppliers(id,name) VALUES(1,'Supplier');
    INSERT INTO stock_items VALUES(1,'Shrimp','raw food','kg');`);
  const db={prepare(sql){const statement=sqlite.prepare(sql.replace(' FOR UPDATE',''));return {get:async(...args)=>statement.get(...args),all:async(...args)=>statement.all(...args),run:async(...args)=>statement.run(...args)};}};
  return {db,sqlite};
}
test('approved request gets one linked order and becomes visible to delivery receiving',async t=>{
  const {db}=fixture(t);assert.equal((await pending(db)).length,0);
  const order=await ensureRequestPurchase(db,1,'PO-1','2026-12-12');assert.equal(order.created,true);
  const rows=await pending(db);assert.equal(rows.length,1);assert.equal(rows[0].requestReference,'RF-1');assert.equal(rows[0].remaining,5);
  const retry=await ensureRequestPurchase(db,1,'PO-2','2026-12-12');assert.equal(retry.created,false);assert.equal(retry.id,order.id);
  assert.equal((await pending(db)).length,1);
});
test('empty or unapproved requests cannot silently produce an approved request without item lines',async t=>{
  const {db,sqlite}=fixture(t);sqlite.exec('DELETE FROM request_items');
  await assert.rejects(ensureRequestPurchase(db,1,'PO-1','2026-12-12'),{status:409});
  sqlite.exec("UPDATE requests SET status='DRAFT'");
  await assert.rejects(ensureRequestPurchase(db,1,'PO-1','2026-12-12'),{status:409});
  assert.equal(sqlite.prepare('SELECT count(*) AS count FROM purchase_requests').get().count,0);
});

test('an existing order with missing item lines cannot be silently reused',async t=>{
  const {db,sqlite}=fixture(t);
  await ensureRequestPurchase(db,1,'PO-1','2026-12-12');
  sqlite.exec('DELETE FROM purchase_items');
  await assert.rejects(ensureRequestPurchase(db,1,'PO-2','2026-12-12'),{status:409});
  const {workflowIntegrity}=require('../src/workflow-integrity');
  // The production audit also needs booking/payment/outbox tables, so inspect
  // its real order-line query against this fixture and stub unrelated tables.
  const checks=await workflowIntegrity({prepare(sql){return {all:async()=>sql.includes('FROM purchase_requests p WHERE')?db.prepare(sql).all():[]};}});
  assert.equal(checks.approvedOrdersWithoutItems[0].reference,'PO-1');
});


test('non-food requests override the default food supplier with Puregold',async t=>{
  const {db,sqlite}=fixture(t);sqlite.exec("UPDATE stock_items SET name='Plastic bag (M)'");
  const order=await ensureRequestPurchase(db,1,'PO-1','2026-12-12');
  assert.equal(sqlite.prepare('SELECT s.name FROM purchase_requests p JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=?').get(order.id).name,'Puregold');
  await ensureRequestPurchase(db,1,'PO-2','2026-12-12');
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM suppliers WHERE name='Puregold'").get().n,1);
});

test('food and non-food are not silently assigned to the same supplier',async t=>{
  const {db,sqlite}=fixture(t);sqlite.exec("INSERT INTO stock_items VALUES(2,'Zonrox','grocery (food & non-food)','450ml'); INSERT INTO request_items VALUES(1,2,1,50)");
  await assert.rejects(ensureRequestPurchase(db,1,'PO-1','2026-12-12'),/separate requests/);
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM purchase_requests').get().n,0);
});
