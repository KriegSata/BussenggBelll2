// Only the six explicitly approved station-to-login mappings are eligible.
const stationAccounts = [
  ['owner-1', 'owner', 'OWNER'], ['manager-1', 'manager', 'MANAGER'],
  ['accountant-1', 'accountant', 'ACCOUNTANT'], ['kitchen-1', 'kitchen', 'KITCHEN'],
  ['waiter-1', 'waiter', 'WAITER'], ['marketing-1', 'online_marketing', 'ONLINE_MARKETING']
];
const quote = value => '"' + value.replaceAll('"', '""') + '"';
async function migrateStationRecords(client) {
  await client.query('BEGIN');
  try {
    // Coordinate with operational writes, including another app using the same DB.
    await client.query('SELECT pg_advisory_xact_lock(85421001)');
    await client.query(`CREATE TABLE IF NOT EXISTS station_account_migrations (
      source_user_id TEXT PRIMARY KEY, target_user_id TEXT NOT NULL,
      migrated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      moved_references INTEGER NOT NULL DEFAULT 0, counts_json JSONB NOT NULL DEFAULT '{}'::jsonb
    )`);
    const references = (await client.query(`SELECT DISTINCT n.nspname AS schema, t.relname AS table, a.attname AS column
      FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = c.conkey[1]
      WHERE c.contype = 'f' AND c.confrelid = 'public.users'::regclass AND n.nspname = 'public'
        AND cardinality(c.conkey) = 1 ORDER BY 1,2,3`)).rows;
    const tables = [...new Set(['public.users', 'public.people_accounts', ...references.map(ref => `${ref.schema}.${ref.table}`)])].sort();
    for (const table of tables) await client.query(`LOCK TABLE ${table.split('.').map(quote).join('.')} IN SHARE ROW EXCLUSIVE MODE`);
    const summary = [];
    for (const [source, username, expectedRole] of stationAccounts) {
      const sourceRow = (await client.query('SELECT id FROM users WHERE id = $1', [source])).rows[0];
      if (!sourceRow) continue;
      const prior = (await client.query('SELECT target_user_id FROM station_account_migrations WHERE source_user_id = $1', [source])).rows[0];
      const target = (await client.query(prior
        ? 'SELECT user_id, full_name, role FROM people_accounts WHERE user_id = $1'
        : 'SELECT user_id, full_name, role FROM people_accounts WHERE lower(username) = $1', [prior?.target_user_id || username])).rows[0];
      const counts = {};
      for (const ref of references) {
        const table = `${quote(ref.schema)}.${quote(ref.table)}`, column = quote(ref.column);
        const count = Number((await client.query(`SELECT count(*) AS count FROM ${table} WHERE ${column} = $1`, [source])).rows[0].count);
        if (count) counts[`${ref.table}.${ref.column}`] = count;
      }
      const total = Object.values(counts).reduce((a,b) => a+b, 0);
      if (!target) {
        if (total) throw new Error(`Cannot migrate ${source}: its matching account ${prior?.target_user_id || username} is missing.`);
        continue;
      }
      if (!prior && target.role !== expectedRole) {
        if (total) throw new Error(`Cannot migrate ${source}: ${username} is not a ${expectedRole} account.`);
        continue;
      }
      if (total) {
        await client.query('INSERT INTO users (id,name,role,station) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, role=EXCLUDED.role, station=EXCLUDED.station', [target.user_id, target.full_name, target.role, target.role.replaceAll('_',' ')]);
        // Never combine conflicting EOD submissions or discard either report.
        const hasEod = (await client.query("SELECT to_regclass('public.eod_reports') AS name")).rows[0].name;
        if (hasEod) {
          const conflict = (await client.query(`SELECT old.reference AS old_reference, current.reference AS current_reference
            FROM eod_reports old JOIN eod_reports current ON current.submitted_by = $2
              AND current.role = old.role AND current.report_date = old.report_date AND current.service = old.service
            WHERE old.submitted_by = $1 LIMIT 1`, [source,target.user_id])).rows[0];
          if (conflict) throw new Error(`Cannot migrate ${source}: EOD reports ${conflict.old_reference} and ${conflict.current_reference} conflict. Both reports were preserved.`);
        }
        for (const ref of references) {
          if (!counts[`${ref.table}.${ref.column}`]) continue;
          await client.query(`UPDATE ${quote(ref.schema)}.${quote(ref.table)} SET ${quote(ref.column)} = $1 WHERE ${quote(ref.column)} = $2`, [target.user_id,source]);
        }
      }
      await client.query(`INSERT INTO station_account_migrations(source_user_id,target_user_id,moved_references,counts_json)
        VALUES ($1,$2,$3,$4) ON CONFLICT(source_user_id) DO UPDATE SET
        moved_references = station_account_migrations.moved_references + EXCLUDED.moved_references,
        counts_json = station_account_migrations.counts_json || EXCLUDED.counts_json`,[source,target.user_id,total,JSON.stringify(counts)]);
      if (total) summary.push({source,target:target.user_id,references:total,counts});
    }
    await client.query('COMMIT');
    return summary;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
}
module.exports = { migrateStationRecords };
