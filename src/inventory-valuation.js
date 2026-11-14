const { trackedSql } = require('./inventory');
async function report(db, date, from, to) {
  const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith('0000') && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  if (!isDate(date)) throw Object.assign(new Error('A valid valuation date is required.'), { status: 400 });
  if (!isDate(from) || !isDate(to)) throw Object.assign(new Error('A valid usage date range is required.'), { status: 400 });
  if (from > to) throw Object.assign(new Error('From must be on or before To.'), { status: 400 });
  if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 > 366) throw Object.assign(new Error('Keep the usage range to 366 days or less.'), { status: 400 });
  const started = await db.prepare("SELECT value FROM settings WHERE key = 'inventory_valuation_started'").get();
  if (!started || date < started.value || from < started.value) throw Object.assign(new Error('Valuation is available from ' + (started?.value || 'pricing setup') + '. Earlier stock balances are not verified.'), { status: 400 });
  const today = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  if (date > today || to > today) throw Object.assign(new Error('Choose dates on or before today in Manila.'), { status: 400 });
  // Closing stock reuses today's balance with every later movement wound back, because the
  // ledger carries no opening balances: the seed, new items and SQL price loads set on_hand
  // directly, and kitchen issues are the one movement the ledger never records. Prices come
  // from history on or before the chosen day, so a price changed later cannot rewrite it.
  const items = await db.prepare(`
    WITH day AS (SELECT ?::date AS d),
    adjusted AS (
      SELECT stock_item_id, SUM(kilos) AS kilos FROM inventory_ledger, day
      WHERE (created_at AT TIME ZONE 'Asia/Manila')::date > day.d GROUP BY stock_item_id
    ),
    issued AS (
      SELECT stock_item_id, SUM(raw_kilos) AS kilos FROM batches, day
      WHERE (created_at AT TIME ZONE 'Asia/Manila')::date > day.d GROUP BY stock_item_id
    ),
    restored AS (
      SELECT b.stock_item_id, SUM(b.raw_kilos) AS kilos FROM batches b
      JOIN custody_receipts c ON c.source_type = 'BATCH' AND c.source_reference = b.reference
      JOIN reversals r ON r.receipt_id = c.id CROSS JOIN day
      WHERE (r.created_at AT TIME ZONE 'Asia/Manila')::date > day.d GROUP BY b.stock_item_id
    ),
    stock AS (
      SELECT s.id, s.name, s.category, s.unit, s.usual_price,
        GREATEST(0, s.on_hand - COALESCE(a.kilos, 0) + COALESCE(i.kilos, 0) - COALESCE(v.kilos, 0)) AS kilos
      FROM stock_items s CROSS JOIN day
      LEFT JOIN adjusted a ON a.stock_item_id = s.id
      LEFT JOIN issued i ON i.stock_item_id = s.id
      LEFT JOIN restored v ON v.stock_item_id = s.id
      WHERE s.item_type = 'RAW' AND ${trackedSql('s.')}
    )
    SELECT st.id, st.name, st.category, st.unit, st.kilos,
      p.price AS price,
      (p.price IS NULL) AS "noHistory",
      ROUND((st.kilos * p.price)::numeric, 2) AS value
    FROM stock st
    LEFT JOIN LATERAL (
      SELECT h.price FROM item_price_history h
      WHERE h.stock_item_id = st.id AND h.effective_date <= (SELECT d FROM day)
      ORDER BY h.effective_date DESC, h.id DESC LIMIT 1
    ) p ON true
    ORDER BY value DESC, st.name
  `).all(date);
  const usage = await db.prepare(`
    WITH used AS (
      SELECT (b.created_at AT TIME ZONE 'Asia/Manila')::date AS date, b.stock_item_id, SUM(b.raw_kilos) AS kilos
      FROM batches b
      WHERE (b.created_at AT TIME ZONE 'Asia/Manila')::date BETWEEN ?::date AND ?::date
        AND NOT EXISTS (SELECT 1 FROM custody_receipts c JOIN reversals r ON r.receipt_id = c.id
          WHERE c.source_type = 'BATCH' AND c.source_reference = b.reference
            AND (r.created_at AT TIME ZONE 'Asia/Manila')::date <= ?::date)
      GROUP BY (b.created_at AT TIME ZONE 'Asia/Manila')::date, b.stock_item_id
      UNION ALL
      SELECT (m.created_at AT TIME ZONE 'Asia/Manila')::date, m.raw_stock_item_id, SUM(m.raw_kilos)
      FROM takeout_movements m
      WHERE m.action = 'PREPARE' AND m.raw_stock_item_id IS NOT NULL
        AND (m.created_at AT TIME ZONE 'Asia/Manila')::date BETWEEN ?::date AND ?::date
      GROUP BY (m.created_at AT TIME ZONE 'Asia/Manila')::date, m.raw_stock_item_id
    )
    SELECT u.date, SUM(u.kilos) AS kilos,
      CASE WHEN COUNT(*) FILTER (WHERE p.price IS NULL) > 0 THEN NULL ELSE ROUND(SUM(u.kilos * p.price)::numeric, 2) END AS value
    FROM used u JOIN stock_items s ON s.id = u.stock_item_id
    LEFT JOIN LATERAL (
      SELECT h.price FROM item_price_history h
      WHERE h.stock_item_id = u.stock_item_id AND h.effective_date <= u.date
      ORDER BY h.effective_date DESC, h.id DESC LIMIT 1
    ) p ON true
    WHERE s.item_type = 'RAW' AND ${trackedSql('s.')}
    GROUP BY u.date ORDER BY u.date DESC
  `).all(from, to, to, from, to);
  const total = rows => Number(rows.reduce((sum, row) => sum + Number(row.value || 0), 0).toFixed(2));
  return { date, from, to, items, totalValue: total(items), usage, usageTotal: total(usage), missingPrices: items.filter(row => row.value === null && Number(row.kilos) > 0).length + usage.filter(row => row.value === null).length };

}
module.exports = { report };
