const test=require('node:test');
const assert=require('node:assert/strict');
const {createDeliveryOrders}=require('../public/delivery-orders');
function harness() {
  const nodes=new Map(), $=selector=>{
    if(!nodes.has(selector)) nodes.set(selector,{value:'',textContent:'',innerHTML:'',disabled:false,showModal(){this.open=true;},close(){this.open=false;},addEventListener(type,fn){this[type]=fn;}});
    return nodes.get(selector);
  };
  let items=[{purchaseId:11,reference:'PO-11',requestReference:'RF-11',supplierName:'Market',name:'Shrimp',unit:'kg',category:'raw food',remaining:6,stockItemId:1},
    {purchaseId:12,reference:'PO-12',supplierName:'Second supplier',name:'Rice',unit:'kg',category:'grocery (food & non-food)',remaining:8,stockItemId:2}];
  const state={user:{id:'kitchen-1'},busy:false},drafts=[];
  let rows=[];
  const ui=createDeliveryOrders({api:async()=>({items}),state,$,escapeHTML:value=>String(value??'').replaceAll('<','&lt;'),renderDeliveryRows:value=>{rows=value;},deliveryRows:()=>rows,saveDraft:()=>drafts.push(rows),updateSummary(){},confirmAction:async()=>true,feedback(){},store:{get:()=>null},key:()=>''});
  return {$,ui,state,drafts,get rows(){return rows;},set items(value){items=value;}};
}
test('selected kitchen orders populate supplier and quantities and proceed one order at a time',async()=>{
  const h=harness();await h.ui.load();
  h.$('#delivery-order-table').change({target:{id:'delivery-order-all',checked:true}});
  assert.equal(h.$('#delivery-order-selected').textContent,'2 selected');
  await h.$('#receive-selected-orders').click();
  assert.equal(h.$('#delivery-purchase-id').value,11);
  assert.equal(h.$('#supplier-name').value,'Market');
  assert.equal(h.$('#delivery-receive-dialog').open,true);
  assert.equal(h.rows[0].name,'Shrimp');assert.equal(h.rows[0].kilos,6);
  h.items=[{purchaseId:12,reference:'PO-12',supplierName:'Second supplier',name:'Rice',unit:'kg',category:'grocery (food & non-food)',remaining:8}];
  await h.ui.saved(11);
  assert.equal(h.$('#delivery-purchase-id').value,12);
  assert.equal(h.rows[0].kilos,8);assert.equal(h.drafts.length,2);
});
test('clicking a non-first order row opens its receive dialog instead of exhausting the queue',async()=>{
  const h=harness();await h.ui.load();
  h.$('#delivery-order-table').click({target:{closest:selector=>selector==='[data-delivery-order-open]'?{dataset:{deliveryOrderOpen:'12'}}:null}});
  await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(h.$('#delivery-purchase-id').value,12);
  assert.equal(h.$('#supplier-name').value,'Second supplier');
  assert.equal(h.$('#delivery-receive-dialog').open,true);
  assert.equal(h.rows[0].name,'Rice');
});

test('fully received orders disappear and empty state is clear',async()=>{
  const h=harness();await h.ui.load();h.items=[];await h.ui.load();
  assert.ok(h.$('#delivery-order-table').innerHTML.includes('No approved orders awaiting delivery'));
  assert.equal(h.$('#receive-selected-orders').disabled,true);
});
test('switching stations discards stale pending-order responses',async()=>{
  const h=harness();const loading=h.ui.load();h.state.user.id='manager-1';h.ui.reset();await loading;
  assert.ok(!h.$('#delivery-order-table').innerHTML.includes('PO-11'));
});

test('delivery payload preserves the selected purchase order link',()=>{
  const fs=require('node:fs'),vm=require('node:vm');
  const source=fs.readFileSync(require.resolve('../public/app.js'),'utf8');
  const code=source.slice(source.indexOf('function payload(task)'),source.indexOf('async function refreshStock()'));
  const values={'#current-service':'LUNCH','#delivery-purchase-id':'11','#supplier-name':'Market','#delivery-photo':''};
  const context=vm.createContext({$:selector=>({value:values[selector]}),state:{bootstrap:{items:[{id:1,name:'Shrimp',usualPrice:350}]}},deliveryRows:()=>[{name:'Shrimp',kilos:4,category:'raw food'}]});
  vm.runInContext(code,context);
  const result=context.payload('delivery');
  assert.equal(result.body.purchaseRequestId,11);assert.equal(result.body.items[0].acceptedKilos,4);assert.equal(result.body.items[0].stockItemId,1);
});
