const {test,before,after} = require('node:test');
const assert = require('node:assert/strict');
const {Pool} = require('pg');
const {createTestDatabase} = require('./helpers/postgres');
const auth = require('../src/auth');
let db,cleanup,server,base,secondPool;
before(async()=>{
  cleanup=await createTestDatabase();
  process.env.TONG_SNAPSHOT_MODE='off';
  const database=require('../src/db'); db=database.db; await database.ready;
  server=require('../src/server').server;
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  base=`http://127.0.0.1:${server.address().port}`;
  secondPool=new Pool({connectionString:process.env.DATABASE_URL});
});
after(async()=>{
  if(server) await new Promise(resolve=>server.close(resolve));
  if(secondPool) await secondPool.end();
  if(db) await db.close();
  if(cleanup) await cleanup();
});
async function login(username,password='TongTemp2026!') {
 return fetch(`${base}/api/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username,password})});
}
test('a successful login to another account does not reset failures; username matching is normalized',async()=>{
 await db.exec('DELETE FROM login_attempts');
 for(let i=0;i<9;i++) assert.equal((await login(' KITCHEN ','wrong')).status,401);
 assert.equal((await login('owner')).status,200);
 assert.equal((await login('kitchen','wrong')).status,401);
 const denied=await login('KITCHEN');
 assert.equal(denied.status,429);
 assert.equal(denied.headers.get('retry-after'),'900');
});
test('concurrent app connections share an atomic account limit and expired limits recover',async()=>{
 await db.exec('DELETE FROM login_attempts');
 const other={prepare(sql) {
   let i=0; const text=sql.replace(/\?/g,()=>`$${++i}`);
   return {all:async(...p)=>(await secondPool.query(text,p)).rows,run:async(...p)=>secondPool.query(text,p)};
 }};
 const attempts=await Promise.all(Array.from({length:16},(_,i)=>auth.reserveAttempt(i%2?db:other,'shared-user',`192.0.2.${i+1}`)));
 assert.equal(attempts.filter(a=>a.allowed).length,10);
 assert.equal((await auth.reserveAttempt(other,'shared-user','198.51.100.1')).allowed,false);
 await db.exec("UPDATE login_attempts SET expires_at = CURRENT_TIMESTAMP - INTERVAL '1 second'");
 assert.equal((await auth.reserveAttempt(other,'shared-user','198.51.100.1')).allowed,true);
});
test('IP failures cannot be bypassed by changing accounts or a successful login',async()=>{
 await db.exec('DELETE FROM login_attempts');
 for(let i=0;i<35;i++) assert.equal((await login(`missing-${i}`,'wrong')).status,401);
 assert.equal((await login('owner')).status,200);
 for(let i=35;i<40;i++) assert.equal((await login(`missing-${i}`,'wrong')).status,401);
 assert.equal((await login('owner')).status,429);
});
test('session cookie authenticates requests; cross-account queue headers are rejected and logout revokes access',async()=>{
 await db.exec('DELETE FROM login_attempts');
 const signedIn=await login('owner');
 const cookie=signedIn.headers.get('set-cookie').split(';')[0];
 assert.equal((await fetch(`${base}/api/bootstrap`,{headers:{cookie}})).status,200);
 assert.equal((await fetch(`${base}/api/bootstrap`,{headers:{cookie,'x-user-id':'kitchen-1'}})).status,403);
 assert.equal((await fetch(`${base}/api/logout`,{method:'POST',headers:{cookie},body:'{}'})).status,200);
 assert.equal((await fetch(`${base}/api/bootstrap`,{headers:{cookie}})).status,401);
});

test('session probe detects expiration, and expired cookies cannot read operational data',async()=>{
 await db.exec('DELETE FROM login_attempts');
 const signedIn=await login('kitchen');
 const cookie=signedIn.headers.get('set-cookie').split(';')[0];
 const live=await fetch(`${base}/api/session`,{headers:{cookie}});
 assert.equal(live.status,200);
 assert.equal((await live.json()).user.role,'KITCHEN');
 await db.exec("UPDATE login_sessions SET expires_at = CURRENT_TIMESTAMP - INTERVAL '1 second'");
 assert.equal((await fetch(`${base}/api/session`,{headers:{cookie}})).status,401);
 assert.equal((await fetch(`${base}/api/bootstrap`,{headers:{cookie}})).status,401);
});
