const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {clearDownloadedData}=require('../public/auth-privacy');
const source=fs.readFileSync(require('node:path').join(__dirname,'../public/app.js'),'utf8');
const code=source.slice(source.indexOf('let authGeneration ='),source.indexOf('function updateSyncStatus('));
function fixture(fetch) {
 const local=new Map(),session=new Map(),nodes=new Map();
 const storage=data=>({get length(){return data.size;},key:i=>[...data.keys()][i],getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)});
 let reloads=0,cleared=0,closed=0;
 const memory=new Map();
 const context=vm.createContext({
   state:{user:{id:'USR-1',role:'OWNER'},bootstrap:{},undo:{}},
   store:{memory,get:k=>memory.get(k),set:(k,v)=>memory.set(k,v)},
   localStorage:storage(local),sessionStorage:storage(session),clearDownloadedData,
   document:{body:{classList:{add(){}}}},location:{reload(){reloads++;}},
   window:{addEventListener(){}},
   $:selector=>{if(!nodes.has(selector))nodes.set(selector,{hidden:false,replaceChildren(){cleared++;}});return nodes.get(selector);},
   $$:()=>[{close(){closed++;}}],AbortSignal,fetch
 });
 vm.runInContext(code,context);
 return {context,local,session,memory,counts:()=>({reloads,cleared,closed})};
}
test('an expired session clears visible and cached data while preserving unsent drafts',async()=>{
 const ui=fixture(async()=>({status:401,ok:false,json:async()=>({error:'Sign-in required.'})}));
 ui.local.set('tong:api-cache:USR-1:/api/payments','private');
 ui.local.set('tong:draft:USR-1:service','draft');
 ui.session.set('tong:reports:v1:USR-1:query','private report');
 await assert.rejects(ui.context.api('/api/session'),error=>error.status===401&&error.uncertain);
 assert.equal(ui.local.has('tong:api-cache:USR-1:/api/payments'),false);
 assert.equal(ui.session.has('tong:reports:v1:USR-1:query'),false);
 assert.equal(ui.session.get('tong:login-notice'),'expired');
 assert.equal(ui.local.get('tong:draft:USR-1:service'),'draft');
 assert.equal(ui.context.state.user,null);
 assert.equal(ui.context.state.bootstrap,null);
 assert.deepEqual(ui.counts(),{reloads:1,cleared:1,closed:1});
});
test('a response already in flight cannot restore downloaded data after session cleanup',async()=>{
 const requests=[];
 const ui=fixture(()=>new Promise(resolve=>requests.push(resolve)));
 const oldRequest=ui.context.api('/api/payments');
 const expired=ui.context.api('/api/session');
 requests[1]({status:401,ok:false,json:async()=>({error:'Sign-in required.'})});
 await assert.rejects(expired,error=>error.status===401);
 requests[0]({status:200,ok:true,json:async()=>({payments:['private']})});
 await assert.rejects(oldRequest,error=>error.status===401);
 assert.equal(ui.memory.has('api-cache:USR-1:/api/payments'),false);
});
