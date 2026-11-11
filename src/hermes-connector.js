// VPS integration boundary. This module deliberately performs no network calls.
// A future Hermes worker must send by purchase_request_id as its idempotency key,
// recheck that the purchase remains APPROVED and has an assigned company,
// then record SENT/sent_at only after Hermes acknowledges the purchase order.
async function queue(db, order) {
  await db.prepare(`INSERT INTO hermes_purchase_orders(purchase_request_id,payload)
    VALUES (?,?::jsonb) ON CONFLICT(purchase_request_id) DO NOTHING`).run(order.id,JSON.stringify({version:1,...order}));
}
module.exports={queue};
