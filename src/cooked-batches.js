async function listCookedBatches(db) {
  return db.prepare(`SELECT b.id, b.reference, b.stock_item_id AS "stockItemId", b.dish_id AS "dishId", COALESCE(d.name, s.name) AS name,
    b.service, b.created_at, b.cooked_kilos AS cooked, b.freezer_kilos AS freezer,
    COALESCE(a.displayed, 0) AS display,
    b.cooked_kilos::numeric - b.freezer_kilos::numeric - COALESCE(a.displayed, 0) AS standby
    FROM batches b JOIN stock_items s ON s.id = b.stock_item_id LEFT JOIN stock_items d ON d.id = b.dish_id
    LEFT JOIN (
      SELECT l.batch_id, SUM(l.kilos::numeric) AS displayed FROM service_logs l
      WHERE l.batch_id IS NOT NULL AND l.kind = 'DISPLAY'
        AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id
          WHERE c.source_type = 'SERVICE_LOG' AND c.source_reference = 'SERVICE-' || l.id)
      GROUP BY l.batch_id
    ) a ON a.batch_id = b.id
    WHERE NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id
      WHERE c.source_type = 'BATCH' AND c.source_reference = b.reference)
    ORDER BY b.id DESC`).all();
}

async function displayCookedBatch(db, batchId, value, actorId, createdAt) {
  const kilos = Number(value);
  if (!Number.isSafeInteger(batchId) || batchId <= 0 || !Number.isFinite(kilos) || kilos <= 0) throw Object.assign(new Error('A valid cooked batch and positive display kilos are required.'), { status: 400 });
  const batch = (await listCookedBatches(db)).find(batch => batch.id === batchId);
  if (!batch) throw Object.assign(new Error('A valid active cooked batch is required. Refresh the table.'), { status: 409 });
  if (kilos > batch.standby) throw Object.assign(new Error('Display kilos exceed the batch standby quantity. Refresh the table.'), { status: 409 });
  const log = await db.prepare(`INSERT INTO service_logs (kind, stock_item_id, kilos, service, actor_id, created_at, batch_id)
    VALUES ('DISPLAY', ?, ?, ?, ?, ?, ?)`).run(batch.dishId || batch.stockItemId, kilos, batch.service, actorId, createdAt, batch.id);
  return { batch, kilos, logId: log.lastInsertRowid };
}

module.exports = { listCookedBatches, displayCookedBatch };
