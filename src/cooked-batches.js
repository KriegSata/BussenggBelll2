function displayExists(item, service, date) {
  return `EXISTS (SELECT 1 FROM service_logs placed
    WHERE placed.kind = 'DISPLAY' AND placed.stock_item_id = ${item}
      AND placed.service IS NOT DISTINCT FROM ${service}
      AND (placed.created_at AT TIME ZONE 'Asia/Manila')::date = ${date}::date
      AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id
        WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || placed.id))`;
}
function manilaDate(value) {
  return new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
}
async function placementKind(db, itemId, service, createdAt) {
  const row = await db.prepare(`SELECT ${displayExists('?', '?', '?')} AS displayed`).get(itemId, service, manilaDate(createdAt));
  return row.displayed ? 'REFILL' : 'DISPLAY';
}

async function listCookedBatches(db) {
  return db.prepare(`SELECT b.id, b.reference, b.stock_item_id AS "stockItemId", b.dish_id AS "dishId", COALESCE(d.name, s.name) AS name,
    b.service, b.created_at, b.cooked_kilos AS cooked, b.freezer_kilos AS freezer,
    COALESCE(a.displayed, 0) AS display,
    ${displayExists('COALESCE(b.dish_id,b.stock_item_id)', 'b.service', '?')} AS "hasDisplay",
    b.cooked_kilos::numeric - b.freezer_kilos::numeric - COALESCE(a.displayed, 0) AS standby
    FROM batches b JOIN stock_items s ON s.id = b.stock_item_id LEFT JOIN stock_items d ON d.id = b.dish_id
    LEFT JOIN (
      SELECT l.batch_id, SUM(l.kilos::numeric) AS displayed FROM service_logs l
      WHERE l.batch_id IS NOT NULL AND l.kind IN ('DISPLAY','REFILL')
        AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id
          WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || l.id)
      GROUP BY l.batch_id
    ) a ON a.batch_id = b.id
    WHERE NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id
      WHERE c.source_type = 'BATCH' AND c.source_reference = b.reference)
    ORDER BY b.id DESC`).all(manilaDate(new Date()));
}

async function displayCookedBatch(db, batchId, value, actorId, createdAt) {
  const kilos = Number(value);
  if (!Number.isSafeInteger(batchId) || batchId <= 0 || !Number.isFinite(kilos) || kilos <= 0) throw Object.assign(new Error('A valid cooked batch and positive display kilos are required.'), { status: 400 });
  const batch = (await listCookedBatches(db)).find(batch => batch.id === batchId);
  if (!batch) throw Object.assign(new Error('A valid active cooked batch is required. Refresh the table.'), { status: 409 });
  if (kilos > batch.standby) throw Object.assign(new Error('Display kilos exceed the batch standby quantity. Refresh the table.'), { status: 409 });
  const kind = await placementKind(db, batch.dishId || batch.stockItemId, batch.service, createdAt);
  const log = await db.prepare(`INSERT INTO service_logs (kind, stock_item_id, kilos, service, actor_id, created_at, batch_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(kind, batch.dishId || batch.stockItemId, kilos, batch.service, actorId, createdAt, batch.id);
  return { batch, kilos, kind, logId: log.lastInsertRowid };
}

module.exports = { listCookedBatches, displayCookedBatch, placementKind };
