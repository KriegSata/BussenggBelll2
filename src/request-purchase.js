// Call inside the request approval/repair transaction, under the app write lock.
async function ensureRequestPurchase(db, requestId, reference, createdAt) {
  const request=await db.prepare('SELECT * FROM requests WHERE id=? FOR UPDATE').get(requestId);
  if(!request || request.status!=='APPROVED' || request.replenishment_stock_item_id)throw Object.assign(new Error('Choose an approved manual stock request.'),{status:409});
  const existing=await db.prepare('SELECT id,reference FROM purchase_requests WHERE request_id=? ORDER BY id LIMIT 1').get(requestId);
  if(existing) {
    if(!await db.prepare('SELECT 1 FROM purchase_items WHERE purchase_request_id=? LIMIT 1').get(existing.id))throw Object.assign(new Error('The linked purchase order has no items. Repair its item details before continuing.'),{status:409});
    return {...existing,created:false};
  }
  const items=await db.prepare('SELECT stock_item_id,kilos,COALESCE(unit_price,0) AS unit_price FROM request_items WHERE request_id=?').all(requestId);
  if(!items.length || !request.approved_by || !request.approved_at)throw Object.assign(new Error('The request needs approved item details before a delivery order can be created.'),{status:409});
  const supplier=await db.prepare('SELECT id FROM suppliers ORDER BY id LIMIT 1').get();
  const supplierId=await require('./supplier-routing').supplierForItems(db,items,request.supplier_id||supplier?.id||null);
  const total=Math.round(items.reduce((sum,item)=>sum+Number(item.kilos)*Number(item.unit_price),0)*100)/100;
  const purchase=await db.prepare(`INSERT INTO purchase_requests (reference,request_id,supplier_id,status,total_estimate,prepared_by,approved_by,created_at,approved_at)
    VALUES (?,?,?,'APPROVED',?,?,?,?,?) RETURNING id,reference`).get(reference,request.id,supplierId,total,request.requested_by,request.approved_by,createdAt,request.approved_at);
  for(const item of items)await db.prepare('INSERT INTO purchase_items (purchase_request_id,stock_item_id,kilos,estimated_price) VALUES (?,?,?,?)').run(purchase.id,item.stock_item_id,item.kilos,item.unit_price);
  return {...purchase,created:true};
}
module.exports={ensureRequestPurchase};
