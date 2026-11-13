// Price-jump alarms. These reuse the alert system src/server.js already owns: the same
// `alerts` table, the same Telegram sender, and the same createAlert callback. Nothing
// here is a parallel mechanism, and nothing here blocks or edits a price.
//
// The threshold lives in the existing `settings` key/value table under one new key, so
// no column or table was added. Missing or unreadable values fall back to 15%.

const THRESHOLD_KEY = 'price_jump_threshold';
const DEFAULT_THRESHOLD = 15;

async function priceJumpThreshold(db) {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').get(THRESHOLD_KEY);
  const value = Number(row?.value);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_THRESHOLD;
}

// The price that applied immediately before this history row: the newest other row for the
// item, else the item's usual price. Returns null when there is no usable baseline, which
// is the case for a brand new item whose price was never set.
async function priorPrice(db, stockItemId, historyId) {
  const row = await db.prepare(`SELECT price FROM item_price_history
    WHERE stock_item_id = ? AND id <> ? ORDER BY effective_date DESC, id DESC LIMIT 1`).get(stockItemId, historyId);
  const recorded = Number(row?.price);
  if (Number.isFinite(recorded) && recorded > 0) return recorded;
  const item = await db.prepare('SELECT usual_price FROM stock_items WHERE id = ?').get(stockItemId);
  const fallback = Number(item?.usual_price);
  return Number.isFinite(fallback) && fallback > 0 ? fallback : null;
}

// Raises at most one alert per history row: the row's id is part of source_reference, which
// createAlert already dedupes on. Returns the alert id, or null when nothing was raised.
async function alertPriceJump({ db, createAlert, user, stockItemId, historyId, name, newPrice, source }) {
  const before = await priorPrice(db, stockItemId, historyId);
  const after = Number(newPrice);
  if (!Number.isFinite(before) || !Number.isFinite(after)) return null;
  const threshold = await priceJumpThreshold(db);
  const change = (after - before) / before * 100;
  if (Math.abs(change) <= threshold) return null;
  const message = `${name} price ${change > 0 ? 'rose' : 'fell'} ${Math.abs(change).toFixed(1)}% from ${before.toFixed(2)} to ${after.toFixed(2)}`
    + `${source ? ` on a ${source === 'PURCHASE' ? 'delivery' : 'manual price change'}` : ''} (limit ${threshold}%).`;
  return await createAlert('PRICE JUMP', message, 'MANAGER', `PRICE-${stockItemId}-${historyId}`, user);
}

module.exports = { priceJumpThreshold, priorPrice, alertPriceJump, THRESHOLD_KEY, DEFAULT_THRESHOLD };
