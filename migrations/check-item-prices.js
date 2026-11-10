/*
 * check-item-prices.js — shows what the delivery price feature actually wrote.
 * Read-only: it changes nothing. Delete this file when you are done.
 *
 *   $env:DATABASE_URL = "postgresql://postgres:newpass123@localhost:5432/tongsbuffet"
 *   node migrations/check-item-prices.js        # summary + last 10 history rows
 *   node migrations/check-item-prices.js 5      # also focus on stock item 5
 *
 * Compare usual_price (the old price the app already kept) against current_price
 * (what a delivery now sets), and read the history rows newest first.
 */
const { Client } = require("pg");

(async () => {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  const focus = Number(process.argv[2]) > 0 ? Number(process.argv[2]) : null;
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const summary = await client.query(`SELECT count(*) AS items,
        count(*) FILTER (WHERE current_price > 0) AS priced,
        count(*) FILTER (WHERE price_updated_at IS NOT NULL) AS with_timestamp
      FROM stock_items`);
    const history = await client.query(`SELECT h.id, h.stock_item_id, i.name, h.price,
        h.effective_date, h.source, h.delivery_id, h.changed_by, h.note, h.created_at
      FROM item_price_history h JOIN stock_items i ON i.id = h.stock_item_id
      ${focus ? "WHERE h.stock_item_id = $1" : ""}
      ORDER BY h.id DESC LIMIT 10`, focus ? [focus] : []);
    console.log("\n--- summary ---");
    console.table(summary.rows);
    if (focus) {
      const item = (await client.query(`SELECT id, name, unit, usual_price, current_price, price_updated_at
        FROM stock_items WHERE id = $1`, [focus])).rows[0];
      console.log(`\n--- stock item ${focus} ---`);
      console.table(item ? [item] : [{ note: "no item with that id" }]);
    }
    console.log(`\n--- last ${history.rowCount} history row(s) ---`);
    console.table(history.rows);
    if (!history.rowCount) console.log("No price history yet. Record a delivery with a unitPrice, then run this again.");
  } catch (error) {
    console.error(`Failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
})().catch((error) => { console.error(`Failed: ${error.message}`); process.exitCode = 1; });
