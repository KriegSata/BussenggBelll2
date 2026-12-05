const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createTestDatabase}=require('./helpers/postgres');
const costs=require('../src/item-costs');
let db,server,cleanup,base,directory,itemId,firstPurchase;
before(async()=>{
  cleanup=await createTestDatabase();directory=fs.mkdtempSync(path.join(os.tmpdir(),'tong-item-cost-'));process.env.TONG_DATA_DIR=directory;
  const database=require('../src/db');db=database.db;await database.ready;
  server=require('../src/server').server;await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base='http://127.0.0.1:'+server.address().port;
  itemId=(await db.prepare("INSERT INTO stock_items(name,category,unit) VALUES ('Invoice price chicken','raw food','kg')").run()).lastInsertRowid;
});
after(async()=>{if(server)await new Promise(resolve=>server.close(resolve));if(db)await db.close();if(cleanup)await cleanup();if(directory)fs.rmSync(directory,{recursive:true,force:true});});
async function call(url,body,actor='accountant-1'){
  const response=await fetch(base+url,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-user-id':actor},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,body:await response.json()};
}
function invoiceBody(quantity,unitPrice,date,adjustment=0){return {invoiceReference:'ACTUAL-'+date,invoiceDate:date,dueDate:'2026-12-01',invoiceAmount:quantity*unitPrice+adjustment,adjustment,invoiceFilename:'test.pdf',invoiceFile:'data:application/pdf;base64,JVBERi0xLjQK',items:[{stockItemId:itemId,quantity,unitPrice}]};}
async function purchase(reference,estimate,quantity,price,date,adjustment=0){
  const result=await db.prepare("INSERT INTO purchase_requests(reference,status,total_estimate,prepared_by,approved_by,created_at,approved_at) VALUES (?,'APPROVED',1000,'accountant-1','owner-1',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)").run(reference);
  await db.prepare('INSERT INTO purchase_items(purchase_request_id,stock_item_id,kilos,estimated_price) VALUES (?,?,10,?)').run(result.lastInsertRowid,itemId,estimate);
  const saved=await call('/api/purchases/'+result.lastInsertRowid+'/invoice',invoiceBody(quantity,price,date,adjustment));
  assert.equal(saved.status,200,JSON.stringify(saved.body));return result.lastInsertRowid;
}
test('actual invoice lines persist prices, quantities and estimated prices without allocating total payments',async()=>{
  firstPurchase=await purchase('ITEM-COST-1',100,2,120,'2026-11-05',10);
  await purchase('ITEM-COST-2',90,6,80,'2026-11-05');
  await purchase('ITEM-COST-3',100,4,130,'2026-10-20');
  const line=await db.prepare('SELECT * FROM purchase_invoice_items WHERE purchase_request_id=?').get(firstPurchase);
  assert.equal(line.actual_unit_price,120);assert.equal(line.estimated_unit_price,100);assert.equal(line.quantity,2);
  const metadata=await call('/api/purchases/'+firstPurchase+'/invoice?metadata=1');
  assert.equal(metadata.body.items[0].actualUnitPrice,120);assert.equal(metadata.body.invoice.invoice_date,'2026-11-05');
});
test('weekly chart includes the Manila start date, weights unit prices by quantity and excludes separate fees',async()=>{
  const data=await costs.detail(db,itemId,'weekly',new Date('2026-11-11T10:00:00Z'));
  assert.equal(data.start,'2026-11-05');assert.equal(data.end,'2026-11-11');assert.equal(data.series.length,7);
  const point=data.series[0];assert.equal(point.quantity,8);assert.equal(point.estimated,92.5);assert.equal(point.actual,90);assert.equal(point.variance,-2.5);
  assert.equal(data.series[1].actual,null);
  assert.deepEqual(data.totals,{estimated:740,actual:720,variance:-20});
  const summary=(await costs.summary(db,{start:'2026-11-05',end:'2026-11-11'})).find(row=>row.stock_item_id===itemId);
  assert.equal(summary.actual_cost,720);assert.equal(summary.variance,-20);
});
test('monthly and yearly views use 30 days and 12 months without inventing prices for missing dates',async()=>{
  const now=new Date('2026-11-11T10:00:00Z');
  const monthly=await costs.detail(db,itemId,'monthly',now);assert.equal(monthly.series.length,30);assert.equal(monthly.start,'2026-10-13');assert.equal(monthly.totals.actual,1240);
  const yearly=await costs.detail(db,itemId,'yearly',now);assert.equal(yearly.start,'2025-12-01');assert.equal(yearly.series.length,12);assert.equal(yearly.series[10].actual,130);assert.equal(yearly.series[11].actual,90);assert.equal(yearly.series[0].actual,null);
  const boundary=costs.chartRange('weekly',new Date('2026-11-10T16:01:00Z'));assert.equal(boundary.end,'2026-11-11');
});
test('invoice validation rejects mismatches, duplicate/foreign items and invalid quantities without replacing previous prices',async()=>{
  const valid=invoiceBody(2,120,'2026-11-05',10);
  for(const body of [{...valid,invoiceAmount:999},{...valid,items:[]},{...valid,items:[...valid.items,...valid.items]},{...valid,items:[{stockItemId:999999,quantity:1,unitPrice:100}]},{...valid,items:[{stockItemId:itemId,quantity:11,unitPrice:120}]},{...valid,invoiceDate:'2026-02-30'}]){
    assert.equal((await call('/api/purchases/'+firstPurchase+'/invoice',body)).status,400);
  }
  assert.equal((await db.prepare('SELECT actual_unit_price FROM purchase_invoice_items WHERE purchase_request_id=?').get(firstPurchase)).actual_unit_price,120);
  assert.equal((await call('/api/purchases/'+firstPurchase+'/invoice',valid,'owner-1')).status,403);
});
test('item cost API rejects unsupported periods and unauthorized roles; missing data stays null',async()=>{
  assert.equal((await call('/api/reports/item-costs/'+itemId+'?period=weekly',undefined,'kitchen-1')).status,403);
  assert.equal((await call('/api/reports/item-costs/'+itemId+'?period=daily')).status,400);
  assert.equal((await call('/api/reports/item-costs/999999?period=monthly')).status,404);
  const empty=(await costs.summary(db,{start:'2000-01-01',end:'2000-01-02'})).find(row=>row.stock_item_id===itemId);
  assert.equal(empty.actual_cost,null);assert.equal(empty.variance,null);
});

test('currency totals sum rounded invoice lines while unit prices retain quantity weighting',async()=>{
  await purchase('ITEM-COST-FRACTION-1',1,0.3333,1,'2026-09-01');
  await purchase('ITEM-COST-FRACTION-2',1,0.3333,1,'2026-09-01');
  const rows=await costs.summary(db,{start:'2026-09-01',end:'2026-09-01'});
  assert.equal(rows.find(row=>row.stock_item_id===itemId).actual_cost,0.66);
  const detail=await costs.detail(db,itemId,'monthly',new Date('2026-09-02T00:00:00Z'));
  assert.equal(detail.totals.actual,0.66);
  assert.equal(detail.series.find(point=>point.date==='2026-09-01').actual,1);
});

test('price history preserves each invoice price and its optional Manila time',async()=>{
  const body={...invoiceBody(2,120,'2026-11-05',10),invoiceTime:'19:24:35'};
  assert.equal((await call('/api/purchases/'+firstPurchase+'/invoice',body)).status,200);
  const data=await costs.detail(db,itemId,'weekly',new Date('2026-11-11T10:00:00Z'));
  assert.equal(data.priceHistory.length,2);
  const exact=data.priceHistory.find(row=>row.purchase_request_id===firstPurchase);
  assert.equal(exact.timeKnown,true);assert.equal(exact.price,120);
  assert.equal(exact.estimatedPrice,100);
  assert.equal(new Date(exact.timestamp).toISOString(),'2026-11-05T11:24:35.000Z');
  const legacy=data.priceHistory.find(row=>row.purchase_request_id!==firstPurchase);
  assert.equal(legacy.timeKnown,false);assert.equal(legacy.price,80);
  assert.equal((await call('/api/purchases/'+firstPurchase+'/invoice',{...body,invoiceTime:'24:15'})).status,400);
  const saved=await call('/api/purchases/'+firstPurchase+'/invoice?metadata=1');
  assert.equal(saved.body.invoice.invoice_time,'19:24:35');
});

test('item cards follow the graph period and compare the latest purchase with its predecessor',async()=>{
  const now=new Date('2026-11-11T10:00:00Z');
  const weekly=await costs.detail(db,itemId,'weekly',now);
  assert.deepEqual(weekly.metrics.purchaseCost,{price:120,previousPrice:80,change:40});
  assert.equal(weekly.metrics.totalCost,720);assert.equal(weekly.metrics.totalKilograms,8);
  const monthly=await costs.detail(db,itemId,'monthly',now);
  assert.equal(monthly.metrics.totalCost,1240);assert.equal(monthly.metrics.totalKilograms,12);
  const yearly=await costs.detail(db,itemId,'yearly',now);
  assert.equal(yearly.metrics.totalCost,1240.66);assert.equal(yearly.metrics.totalKilograms,12.6666);
  const earlier=await costs.detail(db,itemId,'monthly',new Date('2026-11-01T10:00:00Z'));
  assert.deepEqual(earlier.metrics.purchaseCost,{price:130,previousPrice:1,change:129});
  const missing=await costs.detail(db,itemId,'weekly',new Date('2026-11-01T10:00:00Z'));
  assert.deepEqual(missing.metrics.purchaseCost,{price:null,previousPrice:null,change:null});
  assert.equal(missing.metrics.totalCost,0);assert.equal(missing.metrics.totalKilograms,0);
});

test('item wastage uses Manila date boundaries and excludes other items, reuse and reversed events',async()=>{
  async function log(kilos,time,stock=itemId,decision='DISCARD'){
    return (await db.prepare("INSERT INTO service_logs(kind,stock_item_id,kilos,decision,actor_id,created_at) VALUES ('LEFTOVER',?,?,?,'waiter-1',?)").run(stock,kilos,decision,time)).lastInsertRowid;
  }
  await log(2,'2026-11-04T16:00:00Z');
  await log(3,'2026-11-11T15:59:59Z');
  await log(7,'2026-11-04T15:59:59Z');
  await log(99,'2026-11-11T16:00:00Z');
  await log(100,'2026-11-05T00:00:00Z',1);
  await log(100,'2026-11-05T00:00:00Z',itemId,'REUSE');
  const reversed=await log(50,'2026-11-05T00:00:00Z');
  const receipt=await db.prepare("INSERT INTO custody_receipts(receipt_number,source_type,source_reference,action,actor_id,actor_role,station,device_id,created_at) VALUES ('ITEM-WASTE-REVERSED','SERVICE_LOG',?,'LEFTOVER','waiter-1','WAITER','WAITER','test',CURRENT_TIMESTAMP)").run('SERVICE-'+reversed);
  await db.prepare('INSERT INTO reversals(receipt_id,created_at) VALUES (?,CURRENT_TIMESTAMP)').run(receipt.lastInsertRowid);
  const now=new Date('2026-11-11T10:00:00Z');
  assert.equal((await costs.detail(db,itemId,'weekly',now)).metrics.totalWastage,5);
  assert.equal((await costs.detail(db,itemId,'monthly',now)).metrics.totalWastage,12);
  assert.equal((await costs.detail(db,itemId,'yearly',now)).metrics.totalWastage,12);
});

test('purchase cost shows decreases and first purchases; gram quantities convert to kilograms',async()=>{
  const stock=(await db.prepare("INSERT INTO stock_items(name,category,unit) VALUES ('Invoice grams','raw food','g')").run()).lastInsertRowid;
  for(const [reference,price,date] of [['GRAMS-1',0.2,'2026-11-01'],['GRAMS-2',0.1,'2026-11-05']]){
    const order=(await db.prepare("INSERT INTO purchase_requests(reference,status,total_estimate,prepared_by,approved_by,created_at) VALUES (?,'APPROVED',1000,'accountant-1','owner-1',CURRENT_TIMESTAMP)").run(reference)).lastInsertRowid;
    await db.prepare('INSERT INTO purchase_items(purchase_request_id,stock_item_id,kilos,estimated_price) VALUES (?,?,500,1)').run(order,stock);
    const body={...invoiceBody(500,price,date),items:[{stockItemId:stock,quantity:500,unitPrice:price}]};
    assert.equal((await call('/api/purchases/'+order+'/invoice',body)).status,200);
  }
  const weekly=await costs.detail(db,stock,'weekly',new Date('2026-11-11T00:00:00Z'));
  assert.deepEqual(weekly.metrics.purchaseCost,{price:0.1,previousPrice:0.2,change:-0.1});
  assert.equal(weekly.metrics.totalCost,50);assert.equal(weekly.metrics.totalKilograms,0.5);
  const first=await costs.detail(db,stock,'weekly',new Date('2026-11-01T00:00:00Z'));
  assert.deepEqual(first.metrics.purchaseCost,{price:0.2,previousPrice:null,change:null});
  const month=await costs.detail(db,stock,'monthly',new Date('2026-11-11T00:00:00Z'));
  assert.equal(month.metrics.totalCost,150);assert.equal(month.metrics.totalKilograms,1);
  const pack=(await db.prepare("INSERT INTO stock_items(name,category,unit) VALUES ('Invoice packs','grocery (food & non-food)','pack')").run()).lastInsertRowid;
  assert.equal((await costs.detail(db,pack,'monthly')).metrics.totalKilograms,null);
});

test('releasing a batch payment without a digital file records item costs cleanly and returns null attachment',async()=>{
  const stock=(await db.prepare("INSERT INTO stock_items(name,category,unit,usual_price) VALUES ('Reconciled shrimp','raw food','kg',400)").run()).lastInsertRowid;
  const sup=(await db.prepare("INSERT INTO suppliers(name,source_type,active) VALUES ('Reconciled Co','SUPPLIER',1) RETURNING id").get()).id;
  const order=(await db.prepare("INSERT INTO purchase_requests(reference,supplier_id,status,total_estimate,prepared_by,approved_by,created_at,approved_at) VALUES ('PO-RECON-1',?,'APPROVED',800,'accountant-1','owner-1',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)").run(sup)).lastInsertRowid;
  const pItem=(await db.prepare('INSERT INTO purchase_items(purchase_request_id,stock_item_id,kilos,estimated_price) VALUES (?,?,2,400)').run(order,stock)).lastInsertRowid;
  const batch=await call('/api/payments/batch',{purchaseRequestIds:[order],method:'BANK',paid_amount:800,priceAdjustments:[{invoice_id:order,purchase_item_id:pItem,original_price:400,actual_paid_price:400,reason_for_change:null}]});
  assert.equal(batch.status,201);
  const payId=batch.body.payments[0].id;
  assert.equal((await call('/api/payments/'+payId+'/approve',{},'owner-1')).status,200);
  assert.equal((await call('/api/payments/'+payId+'/release',{},'accountant-1')).status,200);
  const inv=await call('/api/purchases/'+order+'/invoice');
  assert.equal(inv.status,200);
  assert.equal(inv.body.invoice.file,null);
  const detail=await costs.detail(db,stock,'monthly');
  assert.equal(detail.priceHistory.length,1);
  assert.equal(detail.priceHistory[0].hasAttachment,false);
});
