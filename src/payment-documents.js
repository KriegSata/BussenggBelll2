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
  const mime=doc.file.match(/^data:([^;]+);/)[1];
  const filename=randomUUID()+({ 'application/pdf':'.pdf','image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp' }[mime]);
  fs.mkdirSync(invoiceDirectory(),{recursive:true});
  fs.writeFileSync(path.join(invoiceDirectory(),filename),Buffer.from(doc.file.split(',')[1],'base64'),{flag:'wx'});
  await db.prepare(`INSERT INTO purchase_invoices(purchase_request_id,reference,amount,due_date,file,filename,recorded_by,updated_at)
    VALUES (?,?,?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(purchase_request_id) DO UPDATE SET
    reference=EXCLUDED.reference,amount=EXCLUDED.amount,due_date=EXCLUDED.due_date,file=EXCLUDED.file,filename=EXCLUDED.filename,recorded_by=EXCLUDED.recorded_by,updated_at=CURRENT_TIMESTAMP`)
    .run(purchaseId,doc.reference,doc.amount,doc.due,filename,doc.filename,actor.id);
  await audit(actor,'PURCHASE_INVOICE_RECORDED','purchase_request',purchaseId,{reference:doc.reference,amount:doc.amount,dueDate:doc.due,filename:doc.filename});
}
async function obligations(db) {
  return db.prepare(`SELECT pr.id,pr.reference,s.name AS company,pr.total_estimate,i.reference AS invoice_reference,i.amount AS invoice_amount,
    COALESCE(i.due_date,(SELECT MIN(p.due_date) FROM payments p WHERE p.purchase_request_id=pr.id AND p.status!='DECLINED')) AS due_date,
    i.filename AS invoice_filename,h.status AS hermes_status,
    (SELECT COALESCE(SUM(amount),0) FROM payments p WHERE p.purchase_request_id=pr.id AND p.status='RELEASED') AS released,
    (SELECT string_agg(si.name || ' (' || pi.kilos || ' ' || si.unit || ')', ', ') FROM purchase_items pi JOIN stock_items si ON si.id=pi.stock_item_id WHERE pi.purchase_request_id=pr.id) AS items
    FROM purchase_requests pr LEFT JOIN suppliers s ON s.id=pr.supplier_id LEFT JOIN purchase_invoices i ON i.purchase_request_id=pr.id
    LEFT JOIN hermes_purchase_orders h ON h.purchase_request_id=pr.id WHERE pr.status='APPROVED'
    ORDER BY COALESCE(i.due_date,(SELECT MIN(p.due_date) FROM payments p WHERE p.purchase_request_id=pr.id AND p.status!='DECLINED')) ASC NULLS LAST,pr.id DESC`).all();
}
function attachment(invoice) {
  if (!/^[a-f0-9-]+\.(pdf|png|jpg|webp)$/.test(invoice.file)) throw Object.assign(new Error('Invalid invoice attachment reference.'),{status:400});
  const filename=path.join(invoiceDirectory(),invoice.file);
  if(!fs.existsSync(filename)) throw Object.assign(new Error('The invoice record exists, but its attachment is unavailable on this machine. Attachments are excluded from shared snapshots.'),{status:404});
  const mime={'.pdf':'application/pdf','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp'}[path.extname(filename)];
  return 'data:'+mime+';base64,'+fs.readFileSync(filename).toString('base64');
}
module.exports={date,document,saveInvoice,obligations,attachment};
