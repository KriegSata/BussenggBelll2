/*
 * check-prices.js — shows the pricing state of your database and writes a worksheet.
 *
 * Run in a window that has DATABASE_URL set:
 *   node prices/check-prices.js          prints the report
 *   node prices/check-prices.js --csv    also writes price-list.csv you can open in Excel
 *
 * Read only. Safe to run any time. Delete when done.
 */
const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");

const wantCsv = process.argv.includes("--csv");

const queries = {
  counts: `SELECT item_type AS type,
             count(*)::integer AS items,
             count(*) FILTER (WHERE usual_price > 0) ::integer AS priced,
             count(*) FILTER (WHERE usual_price = 0) ::integer AS unpriced
           FROM stock_items GROUP BY item_type ORDER BY item_type`,
  unpriced: `SELECT id, name, category, unit, on_hand
             FROM stock_items
             WHERE item_type = 'RAW' AND usual_price = 0
             ORDER BY category, name`,
  newest: `SELECT id, name, category, unit, usual_price, item_type
           FROM stock_items ORDER BY id DESC LIMIT 15`,
  possible_duplicates: `SELECT regexp_replace(lower(btrim(name)), '[^a-z0-9 ]', '', 'g') AS similar, count(*) AS rows, string_agg(name, ' | ' ORDER BY name) AS names
           FROM stock_items
           GROUP BY 1 HAVING count(*) > 1
           ORDER BY 2 DESC, 1`,
  price_list: `SELECT id, name, category, unit, on_hand, usual_price
               FROM stock_items
               WHERE item_type = 'RAW'
               ORDER BY category, name`
};

(async () => {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required. Set it in this PowerShell window, then run npm run prices:check.");
  const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000, ssl: process.env.PGSSL === "disable" ? false : (process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : undefined) });
  try {
    await client.connect();
    for (const [label, sql] of Object.entries(queries)) {
      const { rows } = await client.query(sql);
      if (label === "price_list") continue;
      console.log(`\n=== ${label} (${rows.length}) ===`);
      if (rows.length) console.table(rows);
      else console.log("(none)");
    }

    const { rows: priceRows } = await client.query(queries.price_list);
    console.log("\n=== Current raw stock prices (PHP per displayed unit) ===");
    if (priceRows.length) console.table(priceRows.map(row => ({
      ID: row.id, Item: row.name, Bucket: row.category,
      'Stock on hand': `${Number(row.on_hand).toLocaleString('en-PH', { maximumFractionDigits: 6 })} ${row.unit}`,
      'Unit price': `PHP ${Number(row.usual_price).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / ${row.unit}`,
      Status: Number(row.usual_price) > 0 ? 'Priced' : 'Not priced'
    })));
    else console.log('(no raw stock items)');
    console.log('Prepared dishes are not priced as raw stock. These are usual prices, not the latest request prices.');
    const priced = priceRows.filter((row) => row.usual_price > 0).length;
    console.log(`\n=== summary ===`);
    console.log(`raw items:            ${priceRows.length}`);
    console.log(`priced:               ${priced}`);
    console.log(`still at zero:        ${priceRows.length - priced}`);

    if (wantCsv) {
      const escape = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
      const csv = ["name,category,unit,usual_price", ...priceRows.map((row) => [row.name, row.category, row.unit, row.usual_price].map(escape).join(","))].join("\r\n");
      const target = path.join(__dirname, "price-list.csv");
      fs.writeFileSync(target, "\uFEFF" + csv + "\r\n", "utf8");
      console.log(`\nWrote ${target} with ${priceRows.length} rows. Open it in Excel to finish the unpriced ones.`);
    }
  } catch (error) {
    console.error(`Failed: ${error.message || error.code || "Could not connect to PostgreSQL. Check DATABASE_URL and that the server is running."}`);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
})().catch((error) => {
  console.error(`Failed: ${error.message || error.code || "Could not connect to PostgreSQL. Check DATABASE_URL and that the server is running."}`);
  process.exitCode = 1;
});
