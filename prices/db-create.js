/*
 * db-create.js — creates the tongsbuffet database if it does not exist yet.
 * Uses the project's own pg driver, so it works without psql installed.
 *
 * Point DATABASE_URL at a maintenance database on the same server (usually "postgres"):
 *   $env:PGSSL = "disable"
 *   $env:DATABASE_URL = "postgresql://postgres:YOURPASSWORD@localhost:5432/postgres"
 *   node db-create.js
 *
 * Set TONG_DB to use another name. Safe to re-run. Delete this file when done.
 */
const { Client } = require("pg");

const name = process.env.TONG_DB || "tongsbuffet";

(async () => {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required. Point it at the maintenance database, for example postgresql://postgres:PASSWORD@localhost:5432/postgres");
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  console.log((await client.query("select version()")).rows[0].version);
  const existing = await client.query("select 1 from pg_database where datname = $1", [name]);
  if (existing.rowCount) console.log(`Database "${name}" already exists. Nothing to do.`);
  else {
    await client.query(`CREATE DATABASE "${name}"`);
    console.log(`Created database "${name}".`);
  }
  await client.end();
})().catch((error) => {
  console.error(`Failed: ${error.message}`);
  if (/password authentication failed/i.test(error.message)) console.error("The password in DATABASE_URL is wrong. Remember to URL-encode special characters.");
  if (/ECONNREFUSED/i.test(error.message)) console.error("Nothing is answering on that host and port. Check the Postgres service or container is running.");
  process.exitCode = 1;
});
