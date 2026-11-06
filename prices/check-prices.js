/*
 * check-prices.js — shows the pricing state of your database and writes a worksheet.
 *
 * Run in a window that has DATABASE_URL set:
 *   node check-prices.js          prints the report
 *   node check-prices.js --csv    also writes price-list.csv you can open in Excel
 *
 * Read only. Safe to run any time. Delete when done.
 */
const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");

const wantCsv = process.argv.includes("--csv");

const queries = {
  counts: `SELECT item_type AS type,
             count(*) AS items,
             count(*) FILTER (WHERE usual_price > 0) AS priced,
             count(*) FILTER (WHERE usual_price = 0) AS unpriced
           FROM stock_items GROUP BY item_type ORDER BY item_type`,
  unpriced: `SELECT id, name, category, unit, on_hand
             FROM stock_items
             WHERE item_type = 'RAW' AND usual_price = 0
             ORDER BY category, name`,
  newest: `SELECT id, name, category, unit, usual_price, item_type
           FROM stock_items ORDER BY id DESC LIMIT 15`,
  possible_duplicates: `SELECT lower(regexp_replace(btrim(name), '[^a-z0-9 ]', '', 'g')) AS similar, count(*) AS rows, string_agg(name, ' | ' ORDER BY name) AS names
           FROM stock_items
           GROUP BY 1 HAVING count(*) > 1
           ORDER BY 2 DESC, 1`,
  price_list: `SELECT name, category, unit, usual_price
               FROM stock_items
               WHERE item_type = 'RAW'
               ORDER BY category, name`
};

(async () => {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    for (const [label, sql] of Object.entries(queries)) {
      const { rows } = await client.query(sql);
      if (label === "price_list") continue;
      console.log(`\n=== ${label} (${rows.length}) ===`);
      if (rows.length) console.table(rows);
      else console.log("(none)");
    }

    const { rows: priceRows } = await client.query(queries.price_list);
    const priced = priceRows.filter((row) => row.usual_price > 0).length;
    console.log(`\n=== summary ===`);
    console.log(`raw items:            ${priceRows.length}`);
    console.log(`priced:               ${priced}`);
    console.log(`still at zero:        ${priceRows.length - priced}`);

    if (wantCsv) {
      const escape = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
      const csv = ["name,category,unit,usual_price", ...priceRows.map((row) => [row.name, row.category, row.unit, row.usual_price].map(escape).join(","))].join("\n");
      const target = path.join(__dirname, "price-list.csv");
      fs.writeFileSync(target, csv, "utf8");
      console.log(`\nWrote ${target} with ${priceRows.length} rows. Open it in Excel to finish the unpriced ones.`);
    }
  } catch (error) {
    console.error(`Failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
})().catch((error) => {
  console.error(`Failed: ${error.message}`);
  process.exitCode = 1;
});
