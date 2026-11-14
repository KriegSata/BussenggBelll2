const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {createTestDatabase}=require('./helpers/postgres');
const auth=require('../src/auth');
let db,cleanup,server,base,owner,manager,person;
before(async()=>{
 cleanup=await createTestDatabase();process.env.TONG_SNAPSHOT_MODE='off';
 const database=require('../src/db');db=database.db;await database.ready;
 server=require('../src/server').server;await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base=`http://127.0.0.1:${server.address().port}`;
 owner=(await login('owner')).cookie;manager=(await login('manager')).cookie;
 const added=await request('/api/people',owner,{action:'add',fullName:'Recovery Staff',username:'recovery.staff',role:'WAITER',password:'Original-staff-password!'});person=added.body.person;assert.equal(added.status,201);
});
after(async()=>{if(server)await new Promise(r=>server.close(r));if(db)await db.close();if(cleanup)await cleanup();});
async function request(path,cookie,body,headers={}){
 const res=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',...(cookie?{cookie}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
 return {status:res.status,body:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};
}
async function login(username,password='TongTemp2026!',agent='Chrome/130 Windows') {return request('/api/login',null,{username,password},{'user-agent':agent});}
test('only Owner can reset a non-Owner account; secrets are shown once and are not persisted in retry records',async()=>{
 assert.equal((await request('/api/people/reset-password',manager,{id:person.id})).status,403);
 assert.equal((await request('/api/people/reset-password',null,{id:person.id})).status,401);
 const ownerRecord=await db.prepare("SELECT id FROM people_accounts WHERE username = 'owner'").get();
 assert.equal((await request('/api/people/reset-password',owner,{id:ownerRecord.id})).status,403);
 assert.equal((await request('/api/people/reset-password',owner,{id:'invalid'})).status,400);
 const old=(await login('recovery.staff','Original-staff-password!')).cookie;
 const reset=await request('/api/people/reset-password',owner,{id:person.id},{'idempotency-key':'must-not-persist-reset-secret'});
 assert.equal(reset.status,200);assert.ok(reset.body.temporaryPassword.length>=20);
 const row=await db.prepare('SELECT password_hash, must_change_password FROM people_accounts WHERE id = ?').get(person.id);
 assert.equal(auth.verify(reset.body.temporaryPassword,row.password_hash),true);assert.equal(row.must_change_password,true);
 assert.equal((await request('/api/session',old)).status,401);
 assert.equal((await login('recovery.staff','Original-staff-password!')).status,401);
 assert.equal(await db.prepare('SELECT key FROM saved_submissions WHERE key = ?').get('must-not-persist-reset-secret'),undefined);
 assert.ok(!JSON.stringify((await request('/api/people',owner)).body).includes(reset.body.temporaryPassword));
});
test('temporary password permits only required password change; completion rotates session and revokes all other sessions',async()=>{
 const reset=await request('/api/people/reset-password',owner,{id:person.id});
 const temporary=reset.body.temporaryPassword;
 const restricted=await login('recovery.staff',temporary),other=await login('recovery.staff',temporary);
 assert.equal(restricted.body.mustChangePassword,true);
 for(const path of ['/api/bootstrap','/api/sessions','/api/people'])assert.equal((await request(path,restricted.cookie)).status,403);
 assert.equal((await request('/api/account/password',restricted.cookie,{password:'new-password!',confirmPassword:'mismatch'})).status,400);
 assert.equal((await request('/api/account/password',restricted.cookie,{password:temporary,confirmPassword:temporary})).status,400);
 const changed=await request('/api/account/password',restricted.cookie,{password:'New-staff-password!',confirmPassword:'New-staff-password!'},{'idempotency-key':'no-password-change-payload'});
 assert.equal(changed.status,200);assert.notEqual(changed.cookie,restricted.cookie);
 assert.equal((await request('/api/bootstrap',changed.cookie)).status,200);
 assert.equal((await request('/api/session',restricted.cookie)).status,401);
 assert.equal((await request('/api/session',other.cookie)).status,401);
 assert.equal((await login('recovery.staff',temporary)).status,401);
 assert.equal((await login('recovery.staff','New-staff-password!')).status,200);
 const row=await db.prepare('SELECT user_id, must_change_password FROM people_accounts WHERE id = ?').get(person.id);
 assert.equal(row.user_id,person.userId);assert.equal(row.must_change_password,false);
 const persisted=JSON.stringify(await db.prepare('SELECT fingerprint, response FROM saved_submissions').all());
 assert.ok(!persisted.includes(temporary)&&!persisted.includes('New-staff-password!'));
});
test('an older reset session cannot overwrite a newer Owner reset',async()=>{
 const first=await request('/api/people/reset-password',owner,{id:person.id});
 const stale=await login('recovery.staff',first.body.temporaryPassword);
 const latest=await request('/api/people/reset-password',owner,{id:person.id});
 assert.equal((await request('/api/account/password',stale.cookie,{password:'Stale-change-password!',confirmPassword:'Stale-change-password!'})).status,401);
 const fresh=await login('recovery.staff',latest.body.temporaryPassword);
 assert.equal((await request('/api/account/password',fresh.cookie,{password:'Final-staff-password!',confirmPassword:'Final-staff-password!'})).status,200);
});
test('session-management endpoints are removed without signing out the current account',async()=>{
 const signedIn=await login('recovery.staff','Final-staff-password!');
 assert.equal((await request('/api/sessions',signedIn.cookie)).status,404);
 assert.equal((await request('/api/sessions/revoke-others',signedIn.cookie,{})).status,404);
 assert.equal((await request('/api/session',signedIn.cookie)).status,200);
});
