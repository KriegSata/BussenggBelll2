/*
 * run-prices.js — runs ingredients-prices.sql using the project's own pg driver.
 * Use this when psql is not installed. Delete this file when you are done.
 *
 * Run it in the SAME PowerShell window that starts the app, so it already has DATABASE_URL,
 * or set it again:
 *   $env:PGSSL = "disable"
 *   $env:DATABASE_URL = "postgresql://postgres:PASSWORD@localhost:5432/tongsbuffet"
 *   node run-prices.js
 *
 * It prints every result set the SQL file returns. The file's own COMMIT or ROLLBACK
 * at the bottom decides whether anything is actually saved.
 */
const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");

(async () => {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  const sql = fs.readFileSync(path.join(__dirname, "ingredients-prices.sql"), "utf8");
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const results = await client.query(sql);
    const sets = Array.isArray(results) ? results : [results];
    sets.forEach((result, index) => {
      if (!result.rows?.length) return;
      console.log(`\n--- result ${index + 1}: ${result.rowCount} row(s) ---`);
      console.table(result.rows);
    });
    console.log(`\nFinished. The SQL file decided whether to COMMIT or ROLLBACK.`);
  } catch (error) {
    console.error(`SQL failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
})().catch((error) => {
  console.error(`Failed: ${error.message}`);
  process.exitCode = 1;
});
