async function eligibleSpoilage(db, userId, date, service) {
  return db.prepare(`SELECT s.id AS service_log_id, s.stock_item_id, i.name, s.kilos, s.reason,
    s.service, s.created_at, 'SERVICE-' || s.id AS source_reference
    FROM service_logs s JOIN stock_items i ON i.id = s.stock_item_id
    WHERE s.actor_id = ? AND s.kind = 'LEFTOVER' AND s.decision = 'DISCARD'
      AND (s.created_at AT TIME ZONE 'Asia/Manila')::date = ?::date
      AND (? = 'ALL' OR s.service = ?)
      AND s.kilos > 0 AND s.kilos < 'Infinity'::double precision AND btrim(s.reason) <> ''
      AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id
        WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || s.id)
    ORDER BY s.created_at, s.id`).all(userId, date, service, service);
}

async function linkedSpoilage(db, reportIds) {
  if (!reportIds.length) return [];
  return db.prepare(`SELECT e.*, i.name, s.service, 'SERVICE-' || s.id AS source_reference,
    EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id
      WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || s.id) AS reversed
    FROM eod_spoilage_entries e JOIN stock_items i ON i.id = e.stock_item_id
    JOIN service_logs s ON s.id = e.service_log_id
    WHERE e.eod_report_id = ANY(?::int[]) ORDER BY e.id`).all(reportIds);
}

module.exports = { eligibleSpoilage, linkedSpoilage };
