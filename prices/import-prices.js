const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

function priceList() {
  const sql = fs.readFileSync(path.join(__dirname, 'ingredients-prices.sql'), 'utf8');
  const rows = [...sql.matchAll(/^  \('([^']+)',\s*'([^']+)',\s*'([^']+)',\s*([\d.]+)\)/gm)]
    .map(([, name, category, unit, price]) => ({ name, category, unit, price: Number(price) }));
  if (rows.length !== 44 || rows.some(row => !Number.isFinite(row.price) || row.price < 0)) throw Error('Expected the 44 validated Max-3 ingredient prices.');
  return rows;
}

async function applyPrices(client, prices = priceList(), source = 'Max-Main-Branch-3') {
  const keys = new Set();
  for (const row of prices) {
    const key = String(row.name || '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (!key || keys.has(key) || !['raw food', 'grocery (food & non-food)'].includes(row.category) ||
        typeof row.unit !== 'string' || !row.unit.trim() || row.unit.length > 20 ||
        !Number.isFinite(row.price) || row.price < 0 || !require('../src/inventory').tracksStock(row.name)) throw Error('Invalid or duplicate ingredient price entry.');
    keys.add(key);
  }
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock(85421001)');
    const actor = (await client.query("SELECT id FROM users WHERE role='OWNER' ORDER BY id LIMIT 1")).rows[0];
    if (!actor) throw Error('An existing Owner is required to attribute this price import.');
    const migration = fs.readFileSync(path.join(__dirname, '../migrations/price-history.sql'), 'utf8');
    await client.query(migration.replace(/^BEGIN;\s*$/m, '').replace(/^COMMIT;\s*$/m, ''));
    const summary = { created: [], updated: [], unchanged: [] };
    for (const row of prices) {
      const key = row.name.trim().replace(/\s+/g, ' ').toLowerCase();
      const matches = (await client.query("SELECT * FROM stock_items WHERE lower(regexp_replace(btrim(name), '\\s+', ' ', 'g'))=$1 FOR UPDATE", [key])).rows;
      if (matches.length > 1) throw Error(`Ambiguous inventory name: ${row.name}`);
      let item = matches[0];
      if (item && (item.item_type !== 'RAW' || item.unit !== row.unit)) throw Error(`Item type or unit differs for ${row.name}; resolve it before importing.`);
      const created = !item;
      if (created) item = (await client.query("INSERT INTO stock_items (name,category,unit,item_type) VALUES ($1,$2,$3,'RAW') RETURNING *", [row.name,row.category,row.unit])).rows[0];
      const history = (await client.query('SELECT price FROM item_price_history WHERE stock_item_id=$1 ORDER BY effective_date DESC,id DESC LIMIT 1', [item.id])).rows[0];
      if (!created && Number(item.usual_price) === row.price && Number(item.current_price) === row.price && history && Number(history.price) === row.price) {
        summary.unchanged.push(row.name); continue;
      }
      await client.query('UPDATE stock_items SET usual_price=$1,current_price=$1,price_updated_at=statement_timestamp() WHERE id=$2', [row.price,item.id]);
      await client.query(`INSERT INTO item_price_history (stock_item_id,price,effective_date,source,changed_by,note,created_at)
        VALUES ($1,$2,(statement_timestamp() AT TIME ZONE 'Asia/Manila')::date,'MANUAL',$3,$4,statement_timestamp())`, [item.id,row.price,actor.id,`${source} ingredient price import`]);
      await client.query(`INSERT INTO audit_log (actor_id,action,entity_type,entity_id,details_json,created_at)
        VALUES ($1,'INGREDIENT_PRICE_IMPORTED','stock_item',$2,$3,statement_timestamp())`, [actor.id,String(item.id),JSON.stringify({source,name:row.name,unit:row.unit,created,previousUsualPrice:item.usual_price,previousCurrentPrice:item.current_price,price:row.price})]);
      summary[created ? 'created' : 'updated'].push(row.name);
    }
    await client.query('COMMIT'); return summary;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
}

if (require.main === module) {
  if (!process.env.DATABASE_URL) throw Error('Set DATABASE_URL to the real development source database before importing.');
  const client = new Client({connectionString:process.env.DATABASE_URL});
  (async () => { try { await client.connect(); console.log(JSON.stringify(await applyPrices(client), null, 2)); }
    finally { await client.end(); } })().catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { applyPrices, priceList };
