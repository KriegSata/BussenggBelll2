const fs = require('node:fs');
const path = require('node:path');

async function install(db) {
  await db.exec(fs.readFileSync(path.join(__dirname, '../migrations/price-history.sql'), 'utf8'));
}

async function seed(db) {
  await db.exec(`INSERT INTO settings (key, value)
    VALUES ('inventory_valuation_started', (statement_timestamp() AT TIME ZONE 'Asia/Manila')::date::text)
    ON CONFLICT (key) DO NOTHING`);
  // Existing prices establish today's baseline; do not invent historical prices.
  await db.exec(`UPDATE stock_items SET current_price = usual_price
    WHERE current_price = 0 AND price_updated_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM item_price_history h WHERE h.stock_item_id = stock_items.id)`);
  await db.exec(`INSERT INTO item_price_history
    (stock_item_id, price, effective_date, source, changed_by, note, created_at)
    SELECT s.id, s.current_price, (statement_timestamp() AT TIME ZONE 'Asia/Manila')::date,
      'MANUAL', u.id, 'Price at valuation setup', statement_timestamp()
    FROM stock_items s CROSS JOIN LATERAL (
      SELECT id FROM users ORDER BY (role = 'OWNER') DESC, id LIMIT 1
    ) u
    WHERE s.item_type = 'RAW' AND s.current_price > 0
      AND NOT EXISTS (SELECT 1 FROM item_price_history h WHERE h.stock_item_id = s.id)`);
}

module.exports = { install, seed };
