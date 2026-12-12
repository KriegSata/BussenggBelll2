const crypto = require('node:crypto');
const { trackedSql } = require('./inventory');
const { reportDate } = require('./reporting');
const reference = prefix => `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
async function install(db) {
  await db.exec(`ALTER TABLE requests ADD COLUMN IF NOT EXISTS replenishment_stock_item_id INTEGER REFERENCES stock_items(id);
    ALTER TABLE requests ADD COLUMN IF NOT EXISTS forecast_basis JSONB;
    CREATE UNIQUE INDEX IF NOT EXISTS one_pending_replenishment ON requests(replenishment_stock_item_id) WHERE status='DRAFT' AND replenishment_stock_item_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS hermes_purchase_orders (
      id SERIAL PRIMARY KEY, purchase_request_id INTEGER NOT NULL UNIQUE REFERENCES purchase_requests(id),
      status TEXT NOT NULL DEFAULT 'AWAITING_CONNECTOR' CHECK (status IN ('AWAITING_CONNECTOR','SENT','FAILED')),
      payload JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, sent_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS purchase_invoices (
      purchase_request_id INTEGER PRIMARY KEY REFERENCES purchase_requests(id), reference TEXT NOT NULL,
      amount NUMERIC(16,2) NOT NULL CHECK(amount>0), due_date DATE NOT NULL, file TEXT NOT NULL,
      filename TEXT NOT NULL, recorded_by TEXT NOT NULL REFERENCES users(id),updated_at TIMESTAMPTZ NOT NULL
    );
    ALTER TABLE payments ADD COLUMN IF NOT EXISTS payment_purpose TEXT NOT NULL DEFAULT 'LEGACY';
    ALTER TABLE payments ADD COLUMN IF NOT EXISTS due_date DATE;
  `);
}
async function forecast(db, days = 30, range = null) {
  return db.prepare(`WITH raw_usage AS (
    SELECT b.stock_item_id, b.raw_kilos AS quantity, b.created_at FROM batches b
    WHERE ${reportDate('b.created_at', range || days)} AND NOT EXISTS (
      SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id=c.id WHERE c.source_type='BATCH' AND c.source_reference=b.reference)
    UNION ALL
    SELECT t.raw_stock_item_id, t.raw_kilos, t.created_at FROM takeout_movements t
    WHERE t.action='PREPARE' AND ${reportDate('t.created_at', range || days)}
  ), usage AS (
    SELECT stock_item_id, SUM(quantity) AS consumed,
      COUNT(DISTINCT date_trunc('week', created_at AT TIME ZONE 'Asia/Manila')) AS weeks
    FROM raw_usage GROUP BY stock_item_id
  ), ordered AS (
    SELECT pi.stock_item_id, SUM(GREATEST(0, pi.kilos-COALESCE((
      SELECT SUM(di.accepted_kilos) FROM delivery_items di JOIN deliveries d ON d.id=di.delivery_id
      WHERE d.purchase_request_id=p.id AND di.stock_item_id=pi.stock_item_id AND d.status='RECEIVED'
      AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id=c.id WHERE c.source_type='DELIVERY' AND c.source_reference=d.reference)
    ),0))) AS quantity
    FROM (SELECT purchase_request_id,stock_item_id,SUM(kilos) AS kilos FROM purchase_items GROUP BY purchase_request_id,stock_item_id) pi
    JOIN purchase_requests p ON p.id=pi.purchase_request_id WHERE p.status IN ('APPROVED','PENDING_PAYMENT','PARTIAL','PAID')
    GROUP BY pi.stock_item_id
  ) SELECT s.id AS stock_item_id,s.name,s.category,s.unit,s.usual_price,s.reorder_point,
    s.on_hand-s.reserved AS available,COALESCE(o.quantity,0) AS on_order,
    COALESCE(u.consumed,0) AS consumed_kilos,COALESCE(u.weeks,0) AS observed_weeks,
    COALESCE(u.consumed,0)*7.0/? AS avg_weekly_kilos,
    COALESCE(u.consumed,0)*14.0/? AS forecast_next_2_weeks,
    CEIL(GREATEST(0,COALESCE(u.consumed,0)*14.0/?-(s.on_hand-s.reserved)-COALESCE(o.quantity,0))) AS suggested_reorder_kilos
    FROM stock_items s LEFT JOIN usage u ON u.stock_item_id=s.id LEFT JOIN ordered o ON o.stock_item_id=s.id
    WHERE s.item_type='RAW' AND ${trackedSql('s.')} AND NOT EXISTS(SELECT 1 FROM inventory_preferences WHERE stock_item_id=s.id AND removed=1)
    ORDER BY forecast_next_2_weeks DESC,s.name`).all(days, days, days);
}
async function propose(db, stockItemId, actor, audit) {
  const item = (await forecast(db)).find(item => item.stock_item_id === stockItemId);
  const existing = await db.prepare("SELECT id,reference FROM requests WHERE replenishment_stock_item_id=? AND status='DRAFT'").get(stockItemId);
  if (!item || item.available > item.reorder_point || item.suggested_reorder_kilos <= 0) {
    if(existing) {
      await db.prepare("UPDATE requests SET status='CANCELLED' WHERE id=?").run(existing.id);
      await db.prepare("UPDATE alerts SET status='RESOLVED' WHERE source_reference=? AND status='OPEN'").run(existing.reference);
      await audit(actor,'REPLENISHMENT_NO_LONGER_NEEDED','request',existing.id,{stockItemId});
    }
    return;
  }
  const basis = { days:30, bufferDays:14, consumed:item.consumed_kilos, averageDaily:item.consumed_kilos/30,
    target:item.forecast_next_2_weeks, available:item.available, onOrder:item.on_order, suggested:item.suggested_reorder_kilos };
  let requestId = existing?.id;
  if (!requestId) {
    const created = await db.prepare(`INSERT INTO requests(reference,service,requested_by,status,notes,created_at,replenishment_stock_item_id,forecast_basis)
      VALUES (?,'REPLENISHMENT',?,'DRAFT',?,CURRENT_TIMESTAMP,?,?::jsonb)`).run(reference('AUTO-RF'),actor.id,
      'Automatic two-week replenishment proposal. Admin approval required.',stockItemId,JSON.stringify(basis));
    requestId=created.lastInsertRowid;
    await db.prepare(`INSERT INTO alerts(type,message,target_role,source_reference,created_at)
      VALUES ('REPLENISHMENT APPROVAL',?,'MANAGER',?,CURRENT_TIMESTAMP)`).run(item.name+': tentative two-week request requires admin approval.',created.reference);
    await db.prepare('INSERT INTO request_items(request_id,stock_item_id,kilos,unit_price,description,unit) VALUES (?,?,?,?,?,?)')
      .run(requestId,stockItemId,item.suggested_reorder_kilos,item.usual_price, item.name,item.unit);
  } else {
    await db.prepare('UPDATE requests SET forecast_basis=?::jsonb WHERE id=?').run(JSON.stringify(basis),requestId);
    await db.prepare('UPDATE request_items SET kilos=?,unit_price=? WHERE request_id=?').run(item.suggested_reorder_kilos,item.usual_price,requestId);
  }
  await audit(actor,existing?'REPLENISHMENT_UPDATED':'REPLENISHMENT_PROPOSED','request',requestId,basis);
}
async function approve(db, request, actor, body, audit) {
  const current=(await forecast(db)).find(item=>item.stock_item_id===request.replenishment_stock_item_id);
  if(!current||current.available>current.reorder_point||current.suggested_reorder_kilos<=0) throw Object.assign(new Error('The stock or incoming orders changed. This replenishment is no longer needed; refresh approvals.'),{status:409});
  const item = await db.prepare('SELECT * FROM request_items WHERE request_id=?').get(request.id);
  const quantity = body.quantity === undefined ? Number(item.kilos) : Number(body.quantity);
  if (!Number.isFinite(quantity) || quantity<=0 || quantity>1000000) throw Object.assign(new Error('Enter an approved quantity between 0 and 1,000,000.'),{status:400});
  const stock=await db.prepare('SELECT * FROM stock_items WHERE id=?').get(item.stock_item_id);
  if (!stock || stock.item_type!=='RAW') throw Object.assign(new Error('The requested ingredient is unavailable.'),{status:409});
  const purchaseReference=reference('PO');
  const supplierId=await require('./supplier-routing').supplierForItems(db,[stock],body.supplierId ? Number(body.supplierId) : null);
  const company=supplierId ? await db.prepare('SELECT id,name FROM suppliers WHERE id=? AND active=1').get(supplierId) : null;
  if(supplierId&&!company) throw Object.assign(new Error('Choose an active buying company.'),{status:400});
  const estimate=Number((quantity*Number(item.unit_price||0)).toFixed(2));
  const purchase=await db.prepare(`INSERT INTO purchase_requests(reference,request_id,supplier_id,status,total_estimate,prepared_by,approved_by,created_at,approved_at)
    VALUES (?,?,?,'APPROVED',?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`).run(purchaseReference,request.id,supplierId,estimate,request.requested_by,actor.id);
  await db.prepare('INSERT INTO purchase_items(purchase_request_id,stock_item_id,kilos,estimated_price) VALUES (?,?,?,?)').run(purchase.lastInsertRowid,item.stock_item_id,quantity,item.unit_price||0);
  await db.prepare('UPDATE request_items SET kilos=? WHERE request_id=?').run(quantity,request.id);
  await db.prepare("UPDATE requests SET status='ORDERED',approved_by=?,approved_at=CURRENT_TIMESTAMP WHERE id=?").run(actor.id,request.id);
  await db.prepare("UPDATE alerts SET status='RESOLVED' WHERE source_reference=? AND status='OPEN'").run(request.reference);
  await require('./hermes-connector').queue(db,{id:purchase.lastInsertRowid,reference:purchaseReference,requestReference:request.reference,approvedBy:actor.id,company,
    items:[{stockItemId:item.stock_item_id,name:stock.name,quantity,unit:stock.unit,estimatedUnitPrice:Number(item.unit_price||0)}],totalEstimate:estimate});
  await audit(actor,'REPLENISHMENT_APPROVED','request',request.id,{purchaseReference,quantity,estimate,connector:'AWAITING_CONNECTOR'});
  return purchase.lastInsertRowid;
}
module.exports={install,forecast,propose,approve};
