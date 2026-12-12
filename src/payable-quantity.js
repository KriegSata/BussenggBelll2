// Preserve ordered quantities. After receiving starts, invoice checkout uses only
// accepted, non-reversed deliveries, allocated across duplicate PO item rows.
function payableQuantity(alias='pi') {
  return `(CASE WHEN EXISTS (SELECT 1 FROM deliveries receipt WHERE receipt.purchase_request_id=${alias}.purchase_request_id)
    THEN LEAST(${alias}.kilos,COALESCE((SELECT SUM(accepted.accepted_kilos) FROM delivery_items accepted
      JOIN deliveries delivery ON delivery.id=accepted.delivery_id
      WHERE delivery.purchase_request_id=${alias}.purchase_request_id AND accepted.stock_item_id=${alias}.stock_item_id AND delivery.status='RECEIVED'
        AND NOT EXISTS(SELECT 1 FROM custody_receipts custody JOIN reversals reversal ON reversal.receipt_id=custody.id
          WHERE custody.source_type='DELIVERY' AND custody.source_reference=delivery.reference)),0)
      * ${alias}.kilos / NULLIF((SELECT SUM(ordered.kilos) FROM purchase_items ordered
        WHERE ordered.purchase_request_id=${alias}.purchase_request_id AND ordered.stock_item_id=${alias}.stock_item_id),0))
    ELSE ${alias}.kilos END)`;
}
async function receivedPaymentCap(db,purchaseId) {
  const row=await db.prepare(`SELECT EXISTS(SELECT 1 FROM deliveries WHERE purchase_request_id=p.id) AS started,
    COALESCE((SELECT SUM(${payableQuantity('cap_pi')} * COALESCE(cap_pi.draft_price,
      (SELECT a.actual_paid_price FROM payment_price_adjustments a WHERE a.purchase_item_id=cap_pi.id ORDER BY a.id DESC LIMIT 1),cap_pi.estimated_price))
      FROM purchase_items cap_pi WHERE cap_pi.purchase_request_id=p.id),0) AS total
    FROM purchase_requests p WHERE p.id=?`).get(purchaseId);
  return row?.started ? Number(row.total) : null;
}
module.exports={payableQuantity,receivedPaymentCap};
