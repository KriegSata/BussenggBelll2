require('dotenv').config({quiet:true});
const {Client}=require('pg');
const {randomUUID}=require('node:crypto');
const {ensureRequestPurchase}=require('../src/request-purchase');
const ids=process.argv.slice(2).map(Number);
if(!ids.length || ids.some(id=>!Number.isSafeInteger(id)||id<=0))throw new Error('Usage: node scripts/repair-request-orders.js <request-id> [...]');
const client=new Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});
const db={prepare(sql){const statement=()=>{let n=0;return sql.replace(/\?/g,()=>'$'+(++n));};return {
  get:async(...args)=>(await client.query(statement(),args)).rows[0],
  all:async(...args)=>(await client.query(statement(),args)).rows,
  run:async(...args)=>client.query(statement(),args)
};}};
(async()=>{
  try {
    await client.connect();await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(85421001)');
    const result=[];
    for(const id of new Set(ids)) {
      const now=new Date().toISOString();
      const purchase=await ensureRequestPurchase(db,id,'PO-'+randomUUID().slice(0,8).toUpperCase(),now);
      if(purchase.created)await client.query(`INSERT INTO audit_log(actor_id,action,entity_type,entity_id,details_json,created_at)
        SELECT approved_by,'REQUEST_PURCHASE_LINK_REPAIRED','request',id::text,$2,$3 FROM requests WHERE id=$1`,[id,JSON.stringify({purchaseId:purchase.id,purchaseReference:purchase.reference,reason:'Repair approved request missing its delivery purchase order.'}),now]);
      result.push({requestId:id,purchaseId:purchase.id,purchaseReference:purchase.reference,created:purchase.created});
    }
    await client.query('COMMIT');console.log(JSON.stringify(result));
  } catch(error) {
    await client.query('ROLLBACK').catch(()=>{});console.error('Request-order repair failed: '+(error.code||'request validation or connection error'));process.exitCode=1;
  } finally {await client.end().catch(()=>{});}
})();
