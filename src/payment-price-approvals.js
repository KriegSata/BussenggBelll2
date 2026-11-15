const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const payable = ['APPROVED', 'PENDING_PAYMENT', 'PARTIAL'];

async function requestPriceApproval(db, user, body, audit, now) {
  const invoiceId = Number(body.invoice_id), itemId = Number(body.purchase_item_id);
  const price = Number(body.requested_price);
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!Number.isSafeInteger(invoiceId) || invoiceId <= 0 || !Number.isSafeInteger(itemId) || itemId <= 0 ||
      !/^\d+(\.\d{1,2})?$/.test(String(body.requested_price)) || !Number.isFinite(price) || price > 1000000 ||
      !reason || reason.length > 500) throw fail('Choose an invoice item, valid requested price, and reason.');
  const item = await db.prepare(`SELECT pi.*, pr.status FROM purchase_items pi
    JOIN purchase_requests pr ON pr.id=pi.purchase_request_id WHERE pi.id=? AND pr.id=? FOR UPDATE OF pi,pr`).get(itemId, invoiceId);
  if (!item || !payable.includes(item.status)) throw fail('Only payable invoice items can request a price change.', 409);
  if (Number(body.original_price) !== Number(item.estimated_price)) throw fail('The original price changed. Refresh and review again.', 409);
  const result = await db.prepare(`INSERT INTO approvals
    (invoice_id,purchase_item_id,requested_by,type,original_price,requested_price,quantity,status,reason,created_at)
    VALUES (?,?,?,'Price Change',?,?,?,'Pending',?,?) RETURNING *`)
    .get(invoiceId, itemId, user.id, item.estimated_price, price, item.kilos, reason, now());
  await audit(user, 'PRICE_CHANGE_APPROVAL_REQUESTED', 'purchase_request', invoiceId, { approvalId: result.id, itemId, price, reason });
  return { approval: result };
}

async function reviewPriceApproval(db, user, id, action, audit, now) {
  const approval = await db.prepare('SELECT * FROM approvals WHERE id=? FOR UPDATE').get(id);
  if (!approval) throw fail('Price change request not found.', 404);
  if (approval.status !== 'Pending') throw fail('This price change has already been reviewed.', 409);
  if (approval.requested_by === user.id) throw fail('Another Owner must review this price change.', 403);
  if (action === 'approve') {
    const item = await db.prepare(`SELECT pi.*,pr.status FROM purchase_items pi JOIN purchase_requests pr ON pr.id=pi.purchase_request_id
      WHERE pi.id=? AND pr.id=? FOR UPDATE OF pi,pr`).get(approval.purchase_item_id, approval.invoice_id);
    if (!item || !payable.includes(item.status) || Number(item.estimated_price) !== Number(approval.original_price) || Number(item.kilos) !== Number(approval.quantity)) {
      throw fail('The invoice item changed. Request a new price review.', 409);
    }
    await db.prepare("UPDATE purchase_items SET draft_price=?,draft_reason='Correction' WHERE id=?").run(approval.requested_price, item.id);
  }
  const status = action === 'approve' ? 'Approved' : 'Declined';
  await db.prepare('UPDATE approvals SET status=?,reviewed_by=?,reviewed_at=? WHERE id=?').run(status, user.id, now(), id);
  await audit(user, `PRICE_CHANGE_${status.toUpperCase()}`, 'purchase_request', approval.invoice_id, { approvalId: id, itemId: approval.purchase_item_id });
  return { approval: await db.prepare('SELECT * FROM approvals WHERE id=?').get(id) };
}

module.exports = { requestPriceApproval, reviewPriceApproval };
