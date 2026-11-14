const {test} = require('node:test');
const assert = require('node:assert/strict');
const {clearDownloadedData} = require('../public/auth-privacy');
const {PendingSync} = require('../public/pending-sync');
function storage() {
 const data=new Map();
 return {get length(){return data.size;},key:i=>[...data.keys()][i],getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
}
test('logout removes downloaded data from all storage but preserves account drafts and queued entries',()=>{
 const local=storage(),session=storage(),memory=new Map();
 for(const key of ['api-cache:USR-1:/api/payments','last-undo:USR-1','draft:USR-1:service','pending:USR-1:service','draft:USR-2:service']) {local.setItem(`tong:${key}`,'saved');memory.set(key,'saved');}
 session.setItem('tong:reports:v1:USR-1:query','report');
 local.setItem('other-app:data','untouched');
 clearDownloadedData(local,session,memory);
 assert.equal(local.getItem('tong:api-cache:USR-1:/api/payments'),null);
 assert.equal(local.getItem('tong:last-undo:USR-1'),null);
 assert.equal(session.length,0);
 assert.equal(memory.has('api-cache:USR-1:/api/payments'),false);
 for(const key of ['draft:USR-1:service','pending:USR-1:service','draft:USR-2:service']) {assert.equal(local.getItem(`tong:${key}`),'saved');assert.equal(memory.get(key),'saved');}
 assert.equal(local.getItem('other-app:data'),'untouched');
});
test('only the signed-in account uploads; another account blocked entry stays intact',async()=>{
 const local=storage();
 for(const user of ['USR-1','USR-2']) local.setItem(`tong:pending:${user}:service`,JSON.stringify({key:user,path:'/api/service-logs',body:{kilos:1},blocked:user==='USR-1'}));
 const queue=new PendingSync(local),sent=[];
 assert.equal(queue.entries(null).length,0);
 await queue.sync(async entry=>{sent.push(entry.userId);return {};},async()=>{},'USR-2');
 assert.deepEqual(sent,['USR-2']);
 assert.equal(queue.entries('USR-1').length,1);
 assert.equal(queue.entries('USR-2').length,0);
});
test('session expiration during upload retains an unblocked retry for the original account',async()=>{
 const local=storage();
 local.setItem('tong:pending:USR-1:service',JSON.stringify({key:'entry1',path:'/api/service-logs',body:{kilos:1}}));
 const queue=new PendingSync(local);
 await queue.sync(async()=>{throw Object.assign(new Error('Sign in again'),{status:401,uncertain:true});},async()=>{},'USR-1');
 assert.equal(queue.entries('USR-1').length,1);
 assert.equal(queue.entries('USR-1')[0].blocked,undefined);
});
