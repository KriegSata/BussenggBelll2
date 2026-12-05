const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../public/app.js'),'utf8');
function harness(api){
 const nodes=new Map();
 const $=selector=>{
  if(!nodes.has(selector))nodes.set(selector,{value:'',textContent:'',innerHTML:'',hidden:false,classList:{remove(){},add(){}},closest(){return this;}});
  return nodes.get(selector);
 };
 const context=vm.createContext({api,$,state:{user:{id:'owner-1',role:'OWNER'}},oversightRoles:['OWNER','MANAGER'],escapeHTML:String,console,
  manilaDishDate:value=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value))});
 vm.runInContext(source.slice(source.indexOf('let kitchenMovementsCache ='),source.indexOf('function batchCode(')),context);
 return {context,$};
}
const movement=(id,action='ISSUE')=>({id,itemId:1,itemName:'Dish liquid',action,quantity:2,unit:'bottle',staffName:'Kitchen Lead',createdAt:'2026-12-04T16:30:00Z'});
test('refresh includes newly saved pull-outs and returns in report and overview',async()=>{
 let rows=[];const h=harness(async()=>({movements:rows}));
 await h.context.loadKitchenMovementWidgets();assert.match(h.$('#kitchen-movements-table').innerHTML,/No kitchen pull-outs/);
 rows=[movement(2,'RETURN'),movement(1)];await h.context.loadKitchenMovementWidgets();
 for(const selector of ['#kitchen-movements-table','#overview-kitchen-movements-table']){
  assert.match(h.$(selector).innerHTML,/Pull Out/);assert.match(h.$(selector).innerHTML,/Pull Back/);
 }
 h.$('#kitchen-movements-from').value='2026-12-05';h.$('#kitchen-movements-to').value='2026-12-05';
 h.context.renderKitchenMovementsDialog();assert.equal(h.$('#kitchen-movements-dialog-status').textContent,'2 transfers shown.');
});
test('an older response cannot overwrite more recent transfer records',async()=>{
 const pending=[];const h=harness(()=>new Promise(resolve=>pending.push(resolve)));
 const older=h.context.loadKitchenMovementWidgets(),newer=h.context.loadKitchenMovementWidgets();
 pending[1]({movements:[movement(1)]});await newer;
 pending[0]({movements:[]});await older;
 assert.match(h.$('#kitchen-movements-table').innerHTML,/Dish liquid/);
});
test('report refresh requests live kitchen transfers even while report totals load',async()=>{
 const code=source.slice(source.indexOf('async function loadReports('),source.indexOf('  const period =',source.indexOf('async function loadReports(')));
 let refreshes=0;
 const context=vm.createContext({reportLoad:0,state:{user:{id:'owner-1'}},reportUpdatedAt:1,$:()=>({}),$$:()=>[],
  loadKitchenMovementWidgets:async()=>{refreshes++;},renderReportAlert(){},Date});
 vm.runInContext(code+'\n}',context);await context.loadReports();await context.loadReports(true);
 assert.equal(refreshes,2);
});
