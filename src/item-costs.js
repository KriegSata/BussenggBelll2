const {reportRange}=require('./reporting');
const {trackedSql}=require('./inventory');
async function install(db) {
  await db.exec(`ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS invoice_date DATE;
    ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS invoice_time TIME;
    ALTER TABLE purchase_invoices ADD COLUMN IF NOT EXISTS adjustment NUMERIC(16,2) NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS purchase_invoice_items (
      purchase_request_id INTEGER NOT NULL REFERENCES purchase_invoices(purchase_request_id) ON DELETE CASCADE,
      stock_item_id INTEGER NOT NULL REFERENCES stock_items(id),unit TEXT NOT NULL,
      quantity NUMERIC(18,4) NOT NULL CHECK(quantity>0),
      estimated_unit_price NUMERIC(16,4) NOT NULL CHECK(estimated_unit_price>=0),
      actual_unit_price NUMERIC(16,2) NOT NULL CHECK(actual_unit_price>=0),
      PRIMARY KEY(purchase_request_id,stock_item_id)
    ); CREATE INDEX IF NOT EXISTS invoice_items_stock ON purchase_invoice_items(stock_item_id);`);
}
const validLines = `FROM purchase_invoice_items l JOIN purchase_invoices i ON i.purchase_request_id=l.purchase_request_id
  JOIN purchase_requests p ON p.id=i.purchase_request_id JOIN stock_items s ON s.id=l.stock_item_id
  WHERE p.status IN ('APPROVED','PENDING_PAYMENT','PARTIAL','PAID') AND l.unit=s.unit`;
async function summary(db,range) {
  return db.prepare(`WITH costs AS (
    SELECT l.stock_item_id,SUM(ROUND(l.quantity*l.estimated_unit_price,2)) AS estimated,SUM(ROUND(l.quantity*l.actual_unit_price,2)) AS actual,SUM(l.quantity) AS quantity
    ${validLines} AND i.invoice_date BETWEEN ?::date AND ?::date GROUP BY l.stock_item_id
  ) SELECT s.id AS stock_item_id,s.name,s.unit,c.quantity AS invoiced_quantity,
    ROUND(c.estimated,2) AS estimated_cost,ROUND(c.actual,2) AS actual_cost,ROUND(c.actual-c.estimated,2) AS variance
    FROM stock_items s LEFT JOIN costs c ON c.stock_item_id=s.id WHERE s.item_type='RAW' AND ${trackedSql('s.')}
    ORDER BY ABS(c.actual-c.estimated) DESC NULLS LAST,s.name`).all(range.start,range.end);
}
function chartRange(period,instant=new Date()) {
  if(!['weekly','monthly','yearly'].includes(period)) throw Object.assign(new Error('Choose weekly, monthly or yearly.'),{status:400});
  if(period!=='yearly')return reportRange(new URL('http://local/?period='+period),instant);
  const end=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(instant);
  const start=new Date(Date.UTC(Number(end.slice(0,4)),Number(end.slice(5,7))-12,1)).toISOString().slice(0,10);
  return {start,end,days:Math.round((Date.parse(end)-Date.parse(start))/86400000)+1};
}
async function detail(db,itemId,period,instant=new Date()) {
  const range=chartRange(period,instant);
  const item=await db.prepare("SELECT id,name,unit FROM stock_items WHERE id=? AND item_type='RAW'").get(itemId);
  if(!item)throw Object.assign(new Error('Inventory item not found.'),{status:404});
  const dateKey=period==='yearly'?"to_char(i.invoice_date,'YYYY-MM')":"i.invoice_date::text";
  const rows=await db.prepare(`SELECT ${dateKey} AS date,SUM(l.quantity) AS quantity,
    SUM(l.quantity*l.estimated_unit_price) AS estimated_total,SUM(l.quantity*l.actual_unit_price) AS actual_total,
    SUM(ROUND(l.quantity*l.estimated_unit_price,2)) AS estimated_cost,SUM(ROUND(l.quantity*l.actual_unit_price,2)) AS actual_cost
    ${validLines} AND l.stock_item_id=? AND i.invoice_date BETWEEN ?::date AND ?::date GROUP BY ${dateKey} ORDER BY date`).all(itemId,range.start,range.end);
  const values=new Map(rows.map(row=>[row.date,row])),points=[];
  let cursor=new Date(range.start+'T00:00:00Z');
  while(cursor.toISOString().slice(0,10)<=range.end) {
    const date=cursor.toISOString().slice(0,period==='yearly'?7:10),row=values.get(date);
    const estimated=row?Number(row.estimated_total)/Number(row.quantity):null,actual=row?Number(row.actual_total)/Number(row.quantity):null;
    points.push({date,label:cursor.toLocaleDateString('en-PH',{timeZone:'UTC',...(period==='yearly'?{month:'short',year:'2-digit'}:{month:'short',day:'numeric'})}),estimated,actual,variance:row?actual-estimated:null,quantity:Number(row?.quantity||0)});
    if(period==='yearly')cursor.setUTCMonth(cursor.getUTCMonth()+1);else cursor.setUTCDate(cursor.getUTCDate()+1);
  }
  const totals=rows.reduce((sum,row)=>({estimated:sum.estimated+Number(row.estimated_cost),actual:sum.actual+Number(row.actual_cost)}),{estimated:0,actual:0});
  totals.estimated=Math.round(totals.estimated*100)/100;totals.actual=Math.round(totals.actual*100)/100;
  const prices=await db.prepare(`SELECT i.purchase_request_id,i.invoice_date::text AS date,i.invoice_time::text AS time,
    l.actual_unit_price AS price,l.estimated_unit_price AS "estimatedPrice",i.reference,(i.file<>'') AS "hasAttachment"
    ${validLines} AND l.stock_item_id=? AND i.invoice_date BETWEEN ?::date AND ?::date
    ORDER BY i.invoice_date,COALESCE(i.invoice_time,'00:00:00'::time),i.purchase_request_id`).all(itemId,range.start,range.end);
  const priceHistory=prices.map(row=>({...row,timestamp:Date.parse(row.date+'T'+(row.time||'00:00:00')+'+08:00'),timeKnown:row.time!==null}));
  const recentPrices=prices.length?await db.prepare(`SELECT l.actual_unit_price AS price
    ${validLines} AND l.stock_item_id=? AND i.invoice_date<=?::date
    ORDER BY i.invoice_date DESC,COALESCE(i.invoice_time,'00:00:00'::time) DESC,i.purchase_request_id DESC LIMIT 2`).all(itemId,range.end):[];
  const purchasePrice=recentPrices[0]?.price??null,previousPrice=recentPrices[1]?.price??null;
  const quantity=rows.reduce((sum,row)=>sum+Number(row.quantity),0);
  const kilogramsPerUnit={kg:1,kilogram:1,kilograms:1,g:0.001,gram:0.001,grams:0.001,mg:0.000001,lb:0.45359237,lbs:0.45359237}[item.unit.trim().toLowerCase()]??null;
  const wastage=await db.prepare(`SELECT COALESCE(SUM(si.kilos),0) AS kilos FROM service_logs si
    WHERE (si.stock_item_id=? OR EXISTS (SELECT 1 FROM dish_ingredient_links l WHERE l.dish_id=si.stock_item_id AND l.ingredient_id=?))
    AND si.kind='LEFTOVER' AND si.decision='DISCARD'
    AND (si.created_at AT TIME ZONE 'Asia/Manila')::date BETWEEN ?::date AND ?::date
    AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id=c.id
      WHERE c.source_type='SERVICE_LOG' AND c.source_reference='SERVICE-' || si.id)`).get(itemId,itemId,range.start,range.end);
  const metrics={purchaseCost:{price:purchasePrice,previousPrice,change:purchasePrice===null||previousPrice===null?null:Math.round((purchasePrice-previousPrice)*100)/100},
    totalCost:totals.actual,totalQuantity:quantity,totalKilograms:kilogramsPerUnit===null?null:Math.round(quantity*kilogramsPerUnit*1e6)/1e6,
    totalWastage:Number(wastage.kilos),wastageScope:'Recorded for this item'};
  return {item,period,start:range.start,end:range.end,series:points,priceHistory,hasData:rows.length>0,
    metrics,
    totals:{...totals,variance:Math.round((totals.actual-totals.estimated)*100)/100},
    note:`Actual invoice price per ${item.unit}. Times are in Manila; invoices without a recorded time are placed at the start of their date. Each point is an invoice, and lines connect recorded prices. Total cost and purchased weight use the selected invoice dates; wastage uses discard dates recorded for this item. Separate fees and discounts are excluded.`};
}
module.exports={install,summary,detail,chartRange};
