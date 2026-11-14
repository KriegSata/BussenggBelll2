const {test,before,after,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const {Pool}=require('pg');
const {createTestDatabase}=require('./helpers/postgres');
const {migrateStationRecords}=require('../src/station-account-migration');
let pool,cleanup;
before(async()=>{cleanup=await createTestDatabase();pool=new Pool({connectionString:process.env.DATABASE_URL});});
after(async()=>{if(pool)await pool.end();if(cleanup)await cleanup();});
beforeEach(async()=>{
 const database=(await pool.query('SELECT current_database() AS name')).rows[0].name;
 assert.match(database,/^tong_test_[a-f0-9]+$/);
 await pool.query(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;
 CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT NOT NULL,role TEXT NOT NULL,station TEXT NOT NULL);
 CREATE TABLE people_accounts(user_id TEXT PRIMARY KEY,full_name TEXT NOT NULL,username TEXT UNIQUE NOT NULL,role TEXT NOT NULL,created_by TEXT REFERENCES users(id));
 CREATE TABLE custody_receipts(id SERIAL PRIMARY KEY,actor_id TEXT REFERENCES users(id),actor_role TEXT,station TEXT,kilos NUMERIC,created_at TIMESTAMPTZ);
 CREATE TABLE related_records(id SERIAL PRIMARY KEY,prepared_by TEXT REFERENCES users(id),approved_by TEXT REFERENCES users(id),amount NUMERIC,details_json JSONB);
 CREATE TABLE eod_reports(id SERIAL PRIMARY KEY,reference TEXT UNIQUE,submitted_by TEXT REFERENCES users(id),role TEXT,report_date DATE,service TEXT,UNIQUE(submitted_by,role,report_date,service));
 INSERT INTO users VALUES ('owner-1','Tong Owner','OWNER','Owner PC'),('kitchen-1','Kitchen Lead','KITCHEN','Kitchen PC');
 INSERT INTO people_accounts VALUES ('USR-2','Tong Owner','owner','OWNER','owner-1'),('USR-5','Kitchen Lead','kitchen','KITCHEN','owner-1'),('USR-99','Kitchen Lead','another.kitchen','KITCHEN','owner-1');
 INSERT INTO custody_receipts(actor_id,actor_role,station,kilos,created_at) VALUES ('kitchen-1','KITCHEN','Kitchen PC',3.25,'2026-11-15T02:00:00Z');
 INSERT INTO related_records(prepared_by,approved_by,amount,details_json) VALUES ('kitchen-1','owner-1',123.45,'{"originalActor":"kitchen-1"}');`);
});
async function migrate(){const client=await pool.connect();try{return await migrateStationRecords(client);}finally{client.release();}}
test('moves all foreign-key references to explicit matching login accounts and preserves record values',async()=>{
 const result=await migrate();assert.ok(result.some(row=>row.source==='kitchen-1'&&row.target==='USR-5'));
 const receipt=(await pool.query('SELECT * FROM custody_receipts')).rows[0];
 assert.equal(receipt.actor_id,'USR-5');assert.equal(receipt.actor_role,'KITCHEN');assert.equal(receipt.station,'Kitchen PC');assert.equal(Number(receipt.kilos),3.25);assert.equal(receipt.created_at.toISOString(),'2026-11-15T02:00:00.000Z');
 const related=(await pool.query('SELECT * FROM related_records')).rows[0];assert.equal(related.prepared_by,'USR-5');assert.equal(related.approved_by,'USR-2');assert.equal(Number(related.amount),123.45);assert.equal(related.details_json.originalActor,'kitchen-1');
 assert.equal((await pool.query("SELECT count(*)::int AS count FROM people_accounts WHERE created_by='owner-1'")).rows[0].count,0);
 assert.equal((await pool.query('SELECT count(*)::int AS count FROM custody_receipts')).rows[0].count,1);
 assert.deepEqual(await migrate(),[]);
});
test('migration mapping is stable after account renaming and does not match another person by name',async()=>{
 await migrate();
 await pool.query("UPDATE people_accounts SET username='renamed.kitchen' WHERE user_id='USR-5'; INSERT INTO people_accounts VALUES ('USR-100','Kitchen Lead','kitchen','KITCHEN','USR-2'); INSERT INTO custody_receipts(actor_id,kilos) VALUES ('kitchen-1',1)");
 await migrate();const rows=(await pool.query('SELECT actor_id FROM custody_receipts')).rows;
 assert.ok(rows.every(row=>row.actor_id==='USR-5'));
 assert.equal((await pool.query("SELECT target_user_id FROM station_account_migrations WHERE source_user_id='kitchen-1'")).rows[0].target_user_id,'USR-5');
});
test('conflicting EOD records abort the whole migration without combining or deleting anything',async()=>{
 await pool.query("INSERT INTO users VALUES ('USR-5','Kitchen Lead','KITCHEN','KITCHEN'); INSERT INTO eod_reports(reference,submitted_by,role,report_date,service) VALUES ('OLD-EOD','kitchen-1','KITCHEN','2026-11-15','ALL'),('NEW-EOD','USR-5','KITCHEN','2026-11-15','ALL')");
 await assert.rejects(migrate(),/OLD-EOD.*NEW-EOD.*conflict/);
 assert.equal((await pool.query('SELECT actor_id FROM custody_receipts')).rows[0].actor_id,'kitchen-1');
 assert.equal((await pool.query('SELECT count(*)::int AS count FROM eod_reports')).rows[0].count,2);
 assert.equal((await pool.query("SELECT created_by FROM people_accounts WHERE user_id='USR-2'")).rows[0].created_by,'owner-1');
});
test('missing matching account or incompatible role leaves records untouched',async()=>{
 await pool.query("DELETE FROM people_accounts WHERE user_id='USR-5'");await assert.rejects(migrate(),/matching account kitchen is missing/);
 assert.equal((await pool.query('SELECT actor_id FROM custody_receipts')).rows[0].actor_id,'kitchen-1');
 await pool.query("INSERT INTO people_accounts VALUES ('USR-5','Kitchen Lead','kitchen','WAITER','owner-1')");await assert.rejects(migrate(),/not a KITCHEN account/);
 assert.equal((await pool.query('SELECT prepared_by FROM related_records')).rows[0].prepared_by,'kitchen-1');
});
