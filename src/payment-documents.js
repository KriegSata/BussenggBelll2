const fail = message => Object.assign(new Error(message),{status:400});
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const invoiceDirectory=()=>path.join(path.resolve(process.env.TONG_DATA_DIR||path.join(__dirname,'../data')),'invoices');
function date(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)) || String(value).startsWith('0000') || Number.isNaN(Date.parse(value+'T00:00:00Z')) || new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value) throw fail('Enter a valid payment or invoice deadline.');
  return value;
}
function document(body) {
  const reference=String(body.invoiceReference||'').trim(),file=String(body.invoiceFile||''),filename=String(body.invoiceFilename||'').trim();
  const amount=Number(body.invoiceAmount);
  if (!reference || reference.length>200 || !Number.isFinite(amount) || amount<=0 || amount>1e12) throw fail('Enter the invoice number and positive invoice total.');
  if (!/^data:(application\/pdf|image\/(png|jpeg|webp));base64,[A-Za-z0-9+/]+=*$/.test(file) || file.length>1400000) throw fail('Attach a PDF, PNG, JPEG or WebP invoice up to 1 MB.');
  return {reference,file,filename:filename.slice(0,200)||'invoice',amount:Math.round(amount*100)/100,due:date(body.dueDate)};
}
async function saveInvoice(db,purchaseId,actor,body,audit) {
  const doc=document(body);
  const invoiceDate=date(body.invoiceDate);
  const invoiceTime=body.invoiceTime==null||body.invoiceTime===''?null:String(body.invoiceTime);
  if(invoiceTime!==null&&!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(invoiceTime))throw fail('Enter a valid invoice time in Manila.');
  const ordered=await invoiceItems(db,purchaseId);
  if(!Array.isArray(body.items)||!body.items.length)throw fail('Enter the actual invoice quantity and unit price for at least one item.');
  const seen=new Set(),lines=[];
  let total=0;
  for(const input of body.items) {
    if(!input||typeof input!=='object')throw fail('Enter valid invoice items.');
    const stockItemId=Number(input.stockItemId),item=ordered.find(item=>item.stockItemId===stockItemId);
    const quantity=Number(input.quantity),unitPrice=Number(input.unitPrice);
    if(!item||seen.has(stockItemId))throw fail('Invoice items must belong to this purchase and appear only once.');
    if(!/^\d+(\.\d{1,4})?$/.test(String(input.quantity))||!Number.isFinite(quantity)||quantity<=0||quantity>Number(item.orderedQuantity))throw fail('Invoice quantity must be positive and no greater than the ordered quantity.');
    if(!/^\d+(\.\d{1,2})?$/.test(String(input.unitPrice))||!Number.isFinite(unitPrice)||unitPrice<0||unitPrice>1e10)throw fail('Enter a nonnegative actual invoice unit price with up to two decimal places.');
    seen.add(stockItemId);total+=Math.round(quantity*unitPrice*100);
    lines.push({stockItemId,quantity,unitPrice,estimatedPrice:Number(item.estimatedPrice),unit:item.unit});
  }
  const adjustment=Number(body.adjustment||0);
  if(!/^-?\d+(\.\d{1,2})?$/.test(String(body.adjustment??0))||!Number.isFinite(adjustment)||Math.abs(adjustment)>1e12)throw fail('Enter valid separate fees or discounts with up to two decimal places.');
  if(total+Math.round(adjustment*100)!==Math.round(doc.amount*100))throw fail('Invoice item totals plus separate fees or discounts must equal the invoice total.');
  const mime=doc.file.match(/^data:([^;]+);/)[1];
  const filename=randomUUID()+({ 'application/pdf':'.pdf','image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp' }[mime]);
  fs.mkdirSync(invoiceDirectory(),{recursive:true});
  fs.writeFileSync(path.join(invoiceDirectory(),filename),Buffer.from(doc.file.split(',')[1],'base64'),{flag:'wx'});
  await db.prepare(`INSERT INTO purchase_invoices(purchase_request_id,reference,amount,due_date,file,filename,recorded_by,updated_at,invoice_date,adjustment,invoice_time)
    VALUES (?,?,?,?,?,?,?,CURRENT_TIMESTAMP,?,?,?) ON CONFLICT(purchase_request_id) DO UPDATE SET
    reference=EXCLUDED.reference,amount=EXCLUDED.amount,due_date=EXCLUDED.due_date,file=EXCLUDED.file,filename=EXCLUDED.filename,recorded_by=EXCLUDED.recorded_by,updated_at=CURRENT_TIMESTAMP,invoice_date=EXCLUDED.invoice_date,adjustment=EXCLUDED.adjustment,invoice_time=EXCLUDED.invoice_time`)
    .run(purchaseId,doc.reference,doc.amount,doc.due,filename,doc.filename,actor.id,invoiceDate,adjustment,invoiceTime);
  await db.prepare('DELETE FROM purchase_invoice_items WHERE purchase_request_id=?').run(purchaseId);
  for(const line of lines) await db.prepare('INSERT INTO purchase_invoice_items(purchase_request_id,stock_item_id,unit,quantity,estimated_unit_price,actual_unit_price) VALUES (?,?,?,?,?,?)')
    .run(purchaseId,line.stockItemId,line.unit,line.quantity,line.estimatedPrice,line.unitPrice);
  await audit(actor,'PURCHASE_INVOICE_RECORDED','purchase_request',purchaseId,{reference:doc.reference,amount:doc.amount,dueDate:doc.due,invoiceDate,invoiceTime,adjustment,items:lines,filename:doc.filename});
}
async function invoiceItems(db,purchaseId) {
  return db.prepare(`SELECT pi.stock_item_id AS "stockItemId",s.name,s.unit,SUM(pi.kilos) AS "orderedQuantity",
    SUM(pi.kilos*pi.estimated_price)/SUM(pi.kilos) AS "estimatedPrice",MAX(l.quantity) AS quantity,MAX(l.actual_unit_price) AS "actualUnitPrice"
    FROM purchase_items pi JOIN stock_items s ON s.id=pi.stock_item_id LEFT JOIN purchase_invoice_items l ON l.purchase_request_id=pi.purchase_request_id AND l.stock_item_id=pi.stock_item_id
    WHERE pi.purchase_request_id=? GROUP BY pi.stock_item_id,s.id ORDER BY s.name`).all(purchaseId);
}
async function obligations(db) {
  return db.prepare(`SELECT pr.id,pr.reference,s.name AS company,pr.total_estimate,
    CASE WHEN i.file<>'' THEN i.reference END AS invoice_reference,
    CASE WHEN i.file<>'' THEN i.amount END AS invoice_amount,
    COALESCE(CASE WHEN i.file<>'' THEN i.due_date END,(SELECT MIN(p.due_date) FROM payments p WHERE p.purchase_request_id=pr.id AND p.status!='DECLINED')) AS due_date,
    CASE WHEN i.file<>'' THEN i.filename END AS invoice_filename,h.status AS hermes_status,
    (SELECT COALESCE(SUM(amount),0) FROM payments p WHERE p.purchase_request_id=pr.id AND p.status='RELEASED') AS released,
    (SELECT string_agg(si.name || ' (' || pi.kilos || ' ' || si.unit || ')', ', ') FROM purchase_items pi JOIN stock_items si ON si.id=pi.stock_item_id WHERE pi.purchase_request_id=pr.id) AS items
    FROM purchase_requests pr LEFT JOIN suppliers s ON s.id=pr.supplier_id LEFT JOIN purchase_invoices i ON i.purchase_request_id=pr.id
    LEFT JOIN hermes_purchase_orders h ON h.purchase_request_id=pr.id WHERE pr.status IN ('APPROVED','PENDING_PAYMENT','PARTIAL','PAID')
    ORDER BY COALESCE(CASE WHEN i.file<>'' THEN i.due_date END,(SELECT MIN(p.due_date) FROM payments p WHERE p.purchase_request_id=pr.id AND p.status!='DECLINED')) ASC NULLS LAST,pr.id DESC`).all();
}
function attachment(invoice) {
  if (!/^[a-f0-9-]+\.(pdf|png|jpg|webp)$/.test(invoice.file)) throw Object.assign(new Error('Invalid invoice attachment reference.'),{status:400});
  const filename=path.join(invoiceDirectory(),invoice.file);
  if(!fs.existsSync(filename)) throw Object.assign(new Error('The invoice record exists, but its attachment is unavailable on this machine. Attachments are excluded from shared snapshots.'),{status:404});
  const mime={'.pdf':'application/pdf','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp'}[path.extname(filename)];
  return 'data:'+mime+';base64,'+fs.readFileSync(filename).toString('base64');
}
module.exports={date,document,saveInvoice,obligations,attachment,invoiceItems};
