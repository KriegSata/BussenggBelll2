const { db } = require('../src/db');
const { ready } = require('../src/database/migrate');

ready.then(async () => {
  console.log('Database schema and startup migrations are up to date.');
  await db.close();
}).catch(async error => {
  console.error(error.message);
  await db.close().catch(() => {});
  process.exitCode = 1;
});
