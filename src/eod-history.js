const { linkedSpoilage } = require('./eod-spoilage');

async function appendRevision(db, report, legacy = false) {
  const clock = await db.prepare("SELECT statement_timestamp() AS captured_at, (statement_timestamp() AT TIME ZONE 'Asia/Manila')::date AS today").get();
  let stock = null;
  if (!legacy && report.report_date === clock.today) {
    stock = {
      items: await db.prepare(`SELECT i.id, i.name, i.item_type, i.unit, i.on_hand, i.reserved,
        i.on_hand - i.reserved AS available, i.freezer AS recorded_freezer_allocation
        FROM stock_items i WHERE NOT EXISTS (SELECT 1 FROM inventory_preferences p WHERE p.stock_item_id = i.id AND p.removed = 1) ORDER BY i.id`).all(),
      batches: await db.prepare(`SELECT b.id, b.reference, i.name, b.freezer_kilos AS recorded_freezer_allocation
        FROM batches b JOIN stock_items i ON i.id = b.dish_id
        WHERE NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id
          WHERE c.source_type = 'BATCH' AND c.source_reference = b.reference) ORDER BY b.id`).all()
    };
  }
  return db.prepare(`INSERT INTO eod_report_revisions
    (eod_report_id, revision_number, legacy_baseline, report_snapshot, spoilage_snapshot, stock_snapshot, actor_id, captured_at)
    VALUES (?, (SELECT COALESCE(MAX(revision_number),0)+1 FROM eod_report_revisions WHERE eod_report_id = ?), ?, ?::jsonb, ?::jsonb, ?::jsonb, ?, ?) RETURNING *`)
    .get(report.id, report.id, legacy, JSON.stringify(report), JSON.stringify(await linkedSpoilage(db, [report.id])), stock ? JSON.stringify(stock) : null, report.submitted_by, clock.captured_at);
}

async function ensureBaseline(db, report) {
  return await db.prepare('SELECT * FROM eod_report_revisions WHERE eod_report_id = ? ORDER BY revision_number DESC LIMIT 1').get(report.id)
    || await appendRevision(db, report, true);
}

async function historyFor(db, reportId) {
  return {
    revisions: await db.prepare('SELECT * FROM eod_report_revisions WHERE eod_report_id = ? ORDER BY revision_number DESC').all(reportId),
    reviews: await db.prepare('SELECT * FROM eod_review_events WHERE eod_report_id = ? ORDER BY id').all(reportId)
  };
}

async function installHistory(db) {
  await db.withSession(true, async () => {
    await db.exec('BEGIN');
    await db.exec(`CREATE OR REPLACE FUNCTION reject_eod_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'EOD history is immutable'; END $$;
      CREATE OR REPLACE TRIGGER immutable_eod_revisions BEFORE UPDATE OR DELETE OR TRUNCATE ON eod_report_revisions
        FOR EACH STATEMENT EXECUTE FUNCTION reject_eod_history_change();
      CREATE OR REPLACE TRIGGER immutable_eod_reviews BEFORE UPDATE OR DELETE OR TRUNCATE ON eod_review_events
        FOR EACH STATEMENT EXECUTE FUNCTION reject_eod_history_change();`);
    const reports = await db.prepare(`SELECT * FROM eod_reports e WHERE NOT EXISTS
      (SELECT 1 FROM eod_report_revisions r WHERE r.eod_report_id = e.id)`).all();
    for (const report of reports) await appendRevision(db, report, true);
    await db.exec('COMMIT');
  });
}

module.exports = { appendRevision, ensureBaseline, historyFor, installHistory };
