async function pending(db) {
  return db.prepare(`WITH ordered AS (
    SELECT purchase_request_id, stock_item_id, SUM(kilos) AS quantity
    FROM purchase_items GROUP BY purchase_request_id, stock_item_id
  ), received AS (
    SELECT d.purchase_request_id, di.stock_item_id, SUM(di.accepted_kilos) AS quantity
    FROM deliveries d JOIN delivery_items di ON di.delivery_id=d.id
    WHERE d.status='RECEIVED' AND NOT EXISTS (
      SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id=c.id
      WHERE c.source_type='DELIVERY' AND c.source_reference=d.reference)
    GROUP BY d.purchase_request_id, di.stock_item_id
  ) SELECT p.id AS "purchaseId", p.reference, request.reference AS "requestReference",
    supplier.name AS "supplierName", p.approved_at AS "approvedAt", stock.id AS "stockItemId",
    stock.name, stock.category, stock.unit, ordered.quantity AS ordered,
    COALESCE(received.quantity,0) AS received,
    ordered.quantity-COALESCE(received.quantity,0) AS remaining
  FROM ordered JOIN purchase_requests p ON p.id=ordered.purchase_request_id
  JOIN stock_items stock ON stock.id=ordered.stock_item_id
  LEFT JOIN requests request ON request.id=p.request_id
  LEFT JOIN suppliers supplier ON supplier.id=p.supplier_id
  LEFT JOIN received ON received.purchase_request_id=p.id AND received.stock_item_id=stock.id
  WHERE p.status IN ('APPROVED','PENDING_PAYMENT','PARTIAL','PAID')
    AND ordered.quantity-COALESCE(received.quantity,0)>0.00000001
  ORDER BY p.approved_at ASC NULLS LAST, p.id, stock.name`).all();
}
module.exports = { pending };
