const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../public/app.js'),'utf8');
const code=source.slice(source.indexOf('async function loadRequests()'),source.indexOf('let approvalLoad'));
function harness(role,task){
  const nodes=new Map();let calls=0;
  const context=vm.createContext({state:{user:{id:'person',role},task},oversightRoles:['OWNER','MANAGER'],
    $:selector=>{if(!nodes.has(selector))nodes.set(selector,{innerHTML:''});return nodes.get(selector);},$$:()=>[],
    escapeHTML:String,requestMoney:String,
    api:async()=>{calls++;return {requests:['DRAFT','APPROVED','PENDING_FULFILLMENT'].map((status,i)=>({id:i,reference:'REQ-'+status,requested_by_name:'Staff',service:'LUNCH',kilos:5,status}))};}
  });vm.runInContext(code,context);return {context,nodes,calls:()=>calls};
}
for(const role of ['OWNER','MANAGER'])test(`${role} reserves approved requests from the dedicated reservation page`,async()=>{
  const h=harness(role,'reserve');await h.context.loadRequests();
  const html=h.nodes.get('#reservation-requests').innerHTML;
  assert.match(html,/REQ-APPROVED/);assert.match(html,/data-action="reserve"/);
  assert.doesNotMatch(html,/REQ-DRAFT|REQ-PENDING_FULFILLMENT|data-action="approve"|data-action="received"/);
});
test('request stock retains its workflow but reservation action belongs to the reservation menu',async()=>{
  const h=harness('OWNER','request');await h.context.loadRequests();
  const html=h.nodes.get('#requests').innerHTML;
  assert.match(html,/data-action="approve"/);assert.match(html,/data-action="received"/);
  assert.doesNotMatch(html,/data-action="reserve"/);
});
for(const role of ['ACCOUNTANT','KITCHEN','WAITER','ONLINE_MARKETING'])test(`${role} cannot load reservation requests`,async()=>{
  const h=harness(role,'reserve');await h.context.loadRequests();assert.equal(h.calls(),0);
});
