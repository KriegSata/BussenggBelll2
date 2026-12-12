// Read-only checks: never infer deliveries, received stock, released money or SMS delivery.
async function workflowIntegrity(db) {
  const checks={
    approvedRequestsWithoutOrders:`SELECT r.id,r.reference FROM requests r WHERE r.status='APPROVED'
      AND NOT EXISTS(SELECT 1 FROM purchase_requests p WHERE p.request_id=r.id)`,
    approvedOrdersWithoutItems:`SELECT p.id,p.reference FROM purchase_requests p WHERE p.request_id IS NOT NULL
      AND p.status IN ('APPROVED','PENDING_PAYMENT','PARTIAL','PAID') AND NOT EXISTS(SELECT 1 FROM purchase_items i WHERE i.purchase_request_id=p.id)`,
    requestsWithDuplicateOrders:`SELECT r.id,r.reference FROM requests r JOIN purchase_requests p ON p.request_id=r.id
      GROUP BY r.id,r.reference HAVING COUNT(*)>1`,
    receivedDeliveriesWithoutItems:`SELECT d.id,d.reference FROM deliveries d WHERE d.status='RECEIVED'
      AND NOT EXISTS(SELECT 1 FROM delivery_items i WHERE i.delivery_id=d.id)`,
    confirmedBookingsWithoutSmsQueue:`SELECT b.id,b.reference FROM table_bookings b WHERE b.bundle_id IS NULL AND b.payment_state='CONFIRMED'
      AND NOT EXISTS(SELECT 1 FROM booking_sms s WHERE s.booking_id=b.id)`,
    releasedPaymentsWithoutReceipt:`SELECT p.id,p.reference FROM payments p WHERE p.status='RELEASED'
      AND NOT EXISTS(SELECT 1 FROM custody_receipts c WHERE c.source_type='PAYMENT' AND c.source_reference=p.reference AND c.action='PAYMENT_RELEASED')`,
    orderedReplenishmentsWithoutOutbox:`SELECT r.id,r.reference FROM requests r WHERE r.status='ORDERED' AND r.replenishment_stock_item_id IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM purchase_requests p JOIN hermes_purchase_orders h ON h.purchase_request_id=p.id WHERE p.request_id=r.id)`
  };
  const results={};
  for(const [name,sql] of Object.entries(checks))results[name]=await db.prepare(sql).all();
  return results;
}
module.exports={workflowIntegrity};
