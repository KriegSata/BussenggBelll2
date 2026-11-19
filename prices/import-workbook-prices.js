const { Client } = require('pg');
const { applyPrices } = require('./import-prices');
const manifest = require('./workbook-prices.json');

async function importWorkbookPrices(client) {
  return applyPrices(client, manifest.prices, manifest.source);
}

if (require.main === module) {
  require('dotenv').config({ quiet: true });
  if (!process.env.DATABASE_URL) throw Error('Set DATABASE_URL before importing.');
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  (async () => {
    try {
      await client.connect();
      console.log(JSON.stringify({ ...await importWorkbookPrices(client), skipped: manifest.skipped }, null, 2));
    } finally { await client.end(); }
  })().catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { importWorkbookPrices };
