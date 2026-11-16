const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createTestDatabase}=require('./helpers/postgres');
let db,server,cleanup,base,dataDir;
before(async()=>{
  cleanup=await createTestDatabase();dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'tong-procurement-'));process.env.TONG_DATA_DIR=dataDir;
  const database=require('../src/db');db=database.db;await database.ready;
  server=require('../src/server').server;await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base='http://127.0.0.1:'+server.address().port;
});
after(async()=>{if(server)await new Promise(resolve=>server.close(resolve));if(db)await db.close();if(cleanup)await cleanup();if(dataDir)fs.rmSync(dataDir,{recursive:true,force:true});});
async function call(url,body,actor='owner-1',key){
  const response=await fetch(base+url,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-user-id':actor,...(key?{'idempotency-key':key}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,body:await response.json()};
}
async function fixture(name){
  const item=await db.prepare("INSERT INTO stock_items(name,category,item_type,unit,on_hand,reorder_point,usual_price) VALUES (?,'raw food','RAW','kg',55,50,100)").run(name);
  await db.prepare("INSERT INTO batches(reference,stock_item_id,raw_kilos,cooked_kilos,service,created_by,created_at) VALUES (?,?,120,110,'LUNCH','kitchen-1',CURRENT_TIMESTAMP-INTERVAL '3 days')").run('HISTORY-'+item.lastInsertRowid,item.lastInsertRowid);
  return item.lastInsertRowid;
}
let purchaseId,ingredient,approvedQuantity;
test('cooking below threshold creates one tentative raw-usage based proposal; repeated input updates it',async()=>{
  ingredient=await fixture('Replenishment chicken');
  const cook=await call('/api/batches',{stockItemId:ingredient,rawKilos:20,cookedKilos:18,freezerKilos:0,service:'LUNCH'},'kitchen-1','AUTO-COOK');
  assert.equal(cook.status,201);
  assert.equal((await call('/api/batches',{stockItemId:ingredient,rawKilos:20,cookedKilos:18,freezerKilos:0,service:'LUNCH'},'kitchen-1','AUTO-COOK')).status,201);
  let rows=await db.prepare("SELECT * FROM requests WHERE replenishment_stock_item_id=? AND status='DRAFT'").all(ingredient);
  assert.equal(rows.length,1);assert.equal(rows[0].forecast_basis.consumed,140);assert.equal(rows[0].forecast_basis.available,35);
  assert.equal(rows[0].forecast_basis.suggested,31);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM hermes_purchase_orders').get()).count,0);
  assert.equal((await call('/api/batches',{stockItemId:ingredient,rawKilos:2,cookedKilos:2,freezerKilos:0,service:'LUNCH'},'kitchen-1')).status,201);
  rows=await db.prepare("SELECT * FROM requests WHERE replenishment_stock_item_id=? AND status='DRAFT'").all(ingredient);
  assert.equal(rows.length,1);assert.equal(rows[0].forecast_basis.consumed,142);
});
test('admin approval creates a PO and Hermes placeholder, without reserving stock or sending externally',async()=>{
  const request=await db.prepare("SELECT * FROM requests WHERE replenishment_stock_item_id=? AND status='DRAFT'").get(ingredient);
  assert.equal((await call(`/api/requests/${request.id}/approve`,{},'kitchen-1')).status,403);
  assert.equal((await call(`/api/requests/${request.id}/approve`,{quantity:-1})).status,400);
  approvedQuantity=request.forecast_basis.suggested+5;
  const approved=await call(`/api/requests/${request.id}/approve`,{quantity:approvedQuantity},'owner-1','AUTO-APPROVE');
  assert.equal(approved.status,200);assert.equal(approved.body.request.status,'ORDERED');purchaseId=approved.body.purchaseId;
  assert.equal((await db.prepare('SELECT reserved FROM stock_items WHERE id=?').get(ingredient)).reserved,0);
  const connector=await db.prepare('SELECT * FROM hermes_purchase_orders WHERE purchase_request_id=?').get(purchaseId);
  assert.equal(connector.status,'AWAITING_CONNECTOR');assert.equal(connector.payload.items[0].quantity,approvedQuantity);
  assert.equal((await call(`/api/requests/${request.id}/approve`,{})).status,409);
  assert.equal((await call(`/api/requests/${request.id}/approve`,{quantity:approvedQuantity},'owner-1','AUTO-APPROVE')).body.purchaseId,purchaseId);
});
test('linked partial deliveries reduce on-order quantities and over-receipt rolls back',async()=>{
  const delivery=await call('/api/deliveries',{purchaseRequestId:purchaseId,supplierName:'Buyer company',items:[{stockItemId:ingredient,kilos:10,acceptedKilos:10,rejectedKilos:0}]},'kitchen-1');
  assert.equal(delivery.status,201);
  const forecast=await call('/api/reports/forecast?days=30');
  assert.equal(forecast.body.forecast.find(row=>row.stock_item_id===ingredient).on_order,approvedQuantity-10);
  const before=(await db.prepare('SELECT on_hand FROM stock_items WHERE id=?').get(ingredient)).on_hand;
  assert.equal((await call('/api/deliveries',{purchaseRequestId:purchaseId,supplierName:'Buyer company',items:[{stockItemId:ingredient,kilos:approvedQuantity,acceptedKilos:approvedQuantity,rejectedKilos:0}]},'kitchen-1')).status,400);
  assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id=?').get(ingredient)).on_hand,before);
});
test('cash advance is logged before an invoice; digital invoice and deadline can follow',async()=>{
  assert.equal((await call('/api/payments',{purchaseRequestId:purchaseId,amount:100,method:'CASH',paymentPurpose:'ADVANCE'},'accountant-1')).status,400);
  const payment=await call('/api/payments',{purchaseRequestId:purchaseId,amount:100,method:'CASH',paymentPurpose:'ADVANCE',dueDate:'2026-01-01'},'accountant-1');
  assert.equal(payment.status,201);assert.equal(payment.body.payment.payment_purpose,'ADVANCE');
  assert.equal((await call(`/api/payments/${payment.body.payment.id}/release`,{},'accountant-1')).status,200);
  assert.equal((await call('/api/payments',{purchaseRequestId:purchaseId,amount:100,method:'BANK',paymentPurpose:'INVOICE',dueDate:'2026-12-01'},'accountant-1')).status,400);
  const invoice={invoiceReference:'INV-TEST',invoiceAmount:500,dueDate:'2026-12-01',invoiceDate:'2026-11-11',items:[{stockItemId:ingredient,quantity:5,unitPrice:100}],invoiceFilename:'invoice.pdf',invoiceFile:'data:application/pdf;base64,JVBERi0xLjQK'};
  assert.equal((await call(`/api/purchases/${purchaseId}/invoice`,invoice,'kitchen-1')).status,403);
  assert.equal((await call(`/api/purchases/${purchaseId}/invoice`,{...invoice,invoiceFile:'data:text/html;base64,SGk='},'accountant-1')).status,400);
  assert.equal((await call(`/api/purchases/${purchaseId}/invoice`,invoice,'accountant-1')).status,200);
  const attachment=await call(`/api/purchases/${purchaseId}/invoice`);
  assert.equal(attachment.body.invoice.file,invoice.invoiceFile);
  assert.equal((await call('/api/payments',{purchaseRequestId:purchaseId,amount:100,method:'BANK',paymentPurpose:'INVOICE',dueDate:'2026-12-01'},'accountant-1')).status,201);
  const obligation=(await call('/api/payment-obligations')).body.obligations.find(row=>row.id===purchaseId);
  assert.equal(obligation.invoice_reference,'INV-TEST');assert.equal(obligation.released,100);assert.equal(obligation.due_date,'2026-12-01');assert.ok(obligation.items.includes('Replenishment chicken'));
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='PURCHASE_INVOICE_RECORDED'").get()).count,1);
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM custody_receipts WHERE action='CASH_ADVANCE_PREPARED'").get()).count,1);
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM custody_receipts WHERE action='INVOICE_RECORDED'").get()).count,1);
});
test('already approved incoming quantities prevent a duplicate replenishment',async()=>{
  const cooking=await call('/api/batches',{stockItemId:ingredient,rawKilos:1,cookedKilos:1,freezerKilos:0,service:'LUNCH'},'kitchen-1');
  assert.equal(cooking.status,201);
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM requests WHERE replenishment_stock_item_id=? AND status='DRAFT'").get(ingredient)).count,0);
});
test('takeout preparation triggers the same buffer; serving takeout does not count raw usage twice',async()=>{
  const raw=await fixture('Takeout replenishment');
  const food=await db.prepare("INSERT INTO takeout_items(name,kind,unit,created_at,updated_at) VALUES ('Replenishment bilao','Bilao','bilao',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)").run();
  const prepared=await call('/api/takeout/record',{action:'PREPARE',itemId:food.lastInsertRowid,rawStockItemId:raw,rawKilos:20,quantity:2},'kitchen-1');
  assert.equal(prepared.status,200);
  const proposal=await db.prepare("SELECT * FROM requests WHERE replenishment_stock_item_id=? AND status='DRAFT'").get(raw);
  assert.equal(proposal.forecast_basis.consumed,140);assert.equal(proposal.forecast_basis.suggested,31);
  assert.equal((await call('/api/takeout/record',{action:'SERVE',itemId:food.lastInsertRowid,quantity:1,cookedKilos:3},'kitchen-1')).status,200);
  const forecast=(await call('/api/reports/forecast?days=30')).body.forecast.find(row=>row.stock_item_id===raw);
  assert.equal(forecast.consumed_kilos,140);
});
test('undoing cooking cancels its no-longer-needed draft replenishment',async()=>{
  const item=await fixture('Undo replenishment');
  const cooking=await call('/api/batches',{stockItemId:item,rawKilos:20,cookedKilos:18,freezerKilos:0,service:'LUNCH'},'kitchen-1');
  assert.equal(cooking.status,201);
  const undone=await call(`/api/custody/${cooking.body.receipt.id}/undo`,{},'kitchen-1');
  assert.equal(undone.status,200);
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM requests WHERE replenishment_stock_item_id=? AND status='DRAFT'").get(item)).count,0);
});
test('on-order balance groups repeated purchase item rows before deducting receipts',async()=>{
  const raw=await fixture('Grouped incoming ingredient');
  const purchase=await call('/api/purchases',{items:[{stockItemId:raw,kilos:10,estimatedPrice:100},{stockItemId:raw,kilos:10,estimatedPrice:100}]},'accountant-1');
  assert.equal(purchase.status,201);
  assert.equal((await call(`/api/purchases/${purchase.body.purchase.id}/approve`,{})).status,200);
  assert.equal((await call('/api/deliveries',{purchaseRequestId:purchase.body.purchase.id,supplierName:'Company',items:[{stockItemId:raw,kilos:10,acceptedKilos:10,rejectedKilos:0}]},'kitchen-1')).status,201);
  const forecast=(await call('/api/reports/forecast?days=30')).body.forecast.find(row=>row.stock_item_id===raw);
  assert.equal(forecast.on_order,10);
});

test('approval supplier choices show latest item prices and order the previous supplier first',async()=>{
  const stock=await fixture('Supplier price comparison item');
  const suppliers=[];
  for(const [name,active] of [['Old supplier',1],['Previous supplier',1],['No history supplier',1],['Inactive supplier',0]]) suppliers.push((await db.prepare('INSERT INTO suppliers(name,active) VALUES (?,?)').run(name,active)).lastInsertRowid);
  for(const [i,supplierId,status,price,age] of [[0,suppliers[0],'APPROVED',300,10],[1,suppliers[1],'PAID',350,2],[2,suppliers[0],'PENDING_APPROVAL',999,0]]) {
    const purchase=await db.prepare('INSERT INTO purchase_requests(reference,supplier_id,status,prepared_by,created_at) VALUES (?,?,?,\'accountant-1\',CURRENT_TIMESTAMP-?::integer*INTERVAL \'1 day\')').run('COMPARE-'+i,supplierId,status,age);
    await db.prepare('INSERT INTO purchase_items(purchase_request_id,stock_item_id,kilos,estimated_price) VALUES (?,?,1,?)').run(purchase.lastInsertRowid,stock,price);
  }
  const request=await db.prepare("INSERT INTO requests(reference,service,requested_by,status,created_at,replenishment_stock_item_id) VALUES ('COMPARE-REQUEST','REPLENISHMENT','kitchen-1','DRAFT',CURRENT_TIMESTAMP,?)").run(stock);
  const response=await call('/api/requests');assert.equal(response.status,200);
  const options=response.body.requests.find(r=>r.id===request.lastInsertRowid).replenishment_suppliers;
  assert.equal(options[0].id,suppliers[1]);assert.equal(Number(options[0].lastPrice),350);
  assert.equal(Number(options.find(s=>s.id===suppliers[0]).lastPrice),300);
  assert.equal(options.find(s=>s.id===suppliers[2]).lastPrice,null);
  assert.ok(!options.some(s=>s.id===suppliers[3]));
});

test('Kitchen sees approved orders, receives partial amounts, and cannot over-receive concurrently',async()=>{
  const stock=await fixture('Kitchen selectable incoming order');
  const purchase=await call('/api/purchases',{items:[{stockItemId:stock,kilos:6,estimatedPrice:100}]},'accountant-1');
  const po=purchase.body.purchase.id;
  assert.equal((await call('/api/deliveries/pending-orders',undefined,'waiter-1')).status,403);
  let orders=await call('/api/deliveries/pending-orders',undefined,'kitchen-1');
  assert.ok(!orders.body.items.some(item=>item.purchaseId===po));
  await call(`/api/purchases/${po}/approve`,{});
  orders=await call('/api/deliveries/pending-orders',undefined,'kitchen-1');
  assert.equal(orders.body.items.find(item=>item.purchaseId===po).remaining,6);
  const delivery=quantity=>({purchaseRequestId:po,supplierName:'Selected supplier',items:[{stockItemId:stock,kilos:quantity,acceptedKilos:quantity,rejectedKilos:0}]});
  const partial=await call('/api/deliveries',delivery(2),'kitchen-1','SELECT-PARTIAL');
  assert.equal(partial.status,201);assert.equal(partial.body.delivery.purchase_request_id,po);
  orders=await call('/api/deliveries/pending-orders',undefined,'kitchen-1');
  assert.equal(orders.body.items.find(item=>item.purchaseId===po).remaining,4);
  const concurrent=await Promise.all([call('/api/deliveries',delivery(4),'kitchen-1','SELECT-FINISH-A'),call('/api/deliveries',delivery(4),'kitchen-1','SELECT-FINISH-B')]);
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[201,400]);
  orders=await call('/api/deliveries/pending-orders',undefined,'kitchen-1');
  assert.ok(!orders.body.items.some(item=>item.purchaseId===po));
  const successful=concurrent.find(result=>result.status===201);
  assert.equal((await call(`/api/custody/${successful.body.receipt.id}/undo`,{},'kitchen-1')).status,200);
  orders=await call('/api/deliveries/pending-orders',undefined,'kitchen-1');
  assert.equal(orders.body.items.find(item=>item.purchaseId===po).remaining,4);
});
