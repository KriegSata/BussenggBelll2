const { Pool } = require('pg');
const { randomUUID } = require('node:crypto');

// Every integration test file owns a new database, never the supplied database.
async function createTestDatabase() {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to a PostgreSQL server with CREATE DATABASE permission for integration tests.');
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  const name = `tong_test_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
  return async () => {
    try { await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`); }
    finally { await admin.end(); }
  };
}
module.exports = { createTestDatabase };
