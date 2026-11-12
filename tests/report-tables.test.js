const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function harness(){
  const hosts=new Map(),printEvents={};
  function host(selector){if(!hosts.has(selector)){
    const nodes=new Map();
    hosts.set(selector,{innerHTML:'',events:{},addEventListener(name,fn){this.events[name]=fn;},querySelector(key){if(!nodes.has(key))nodes.set(key,{innerHTML:'',textContent:'',value:'',hidden:false});return nodes.get(key);},replaceChildren(){this.innerHTML='';}});
  }return hosts.get(selector);}
  const context=vm.createContext({window:{addEventListener(name,fn){printEvents[name]=fn;}}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/report-tables.js'),'utf8'),context);
  const ui=context.createReportTables({$:host,escapeHTML:value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')});
  const columns=[{label:'Item',key:'name'},{label:'Cost',key:'cost',type:'currency',format:value=>'₱'+Number(value).toFixed(2)}];
  const render=(rows,cols=columns)=>ui.render('#table',rows,cols,{title:'Cost report'});
  const node=key=>host('#table').querySelector(key),body=()=>node('[data-report-body]').innerHTML;
  const click=(key,value)=>host('#table').events.click({target:{closest:selector=>selector==='[data-report-'+key+']'?{dataset:{[key==='sort'?'reportSort':'reportPage']:String(value)}}:null}});
  const search=value=>host('#table').events.input({target:{value,matches:()=>true}});
  return {ui,host,node,body,render,click,search,printEvents};
}
test('numeric sorting compares raw values, preserves missing values and distinguishes zero prices',()=>{
  const h=harness();const rows=[{name:'Ten',cost:10},{name:'Two',cost:2},{name:'Missing',cost:null},{name:'Zero',cost:0}];
  h.render(rows);h.click('sort',1);let body=h.body();
  assert.ok(body.indexOf('Zero')<body.indexOf('Two'));assert.ok(body.indexOf('Two')<body.indexOf('Ten'));assert.ok(body.indexOf('Ten')<body.indexOf('Missing'));
  assert.match(body,/₱0.00/);assert.match(body,/report-table-missing/);
  h.click('sort',1);body=h.body();assert.ok(body.indexOf('Ten')<body.indexOf('Two'));assert.ok(body.indexOf('Zero')<body.indexOf('Missing'));
  assert.equal(rows[0].name,'Ten');assert.match(h.node('[data-report-head]').innerHTML,/aria-sort="descending"/);
});
test('search and pagination persist through refresh and printing includes every matching row',()=>{
  const h=harness(),rows=Array.from({length:19},(_,index)=>({name:'Chicken '+index,cost:index}));
  h.render(rows);assert.equal((h.body().match(/<tr>/g)||[]).length,8);
  h.click('page',1);assert.match(h.body(),/Chicken 8/);assert.doesNotMatch(h.body(),/Chicken 0</);
  h.render([...rows]);assert.match(h.body(),/Chicken 8/);
  h.search('Chicken');h.click('page',1);
  const input=h.node('[data-report-search]');input.value='Chicken';
  h.render([...rows,{name:'Chicken 19',cost:19}]);assert.equal(h.node('[data-report-search]'),input);assert.equal(input.value,'Chicken');
  h.printEvents.beforeprint();assert.equal((h.body().match(/<tr>/g)||[]).length,20);
  h.printEvents.afterprint();assert.equal((h.body().match(/<tr>/g)||[]).length,8);assert.match(h.body(),/Chicken 8/);
  h.search('not found');assert.match(h.body(),/No matching records/);assert.equal(h.node('[data-report-count]').textContent,'0 of 20 records');
  h.ui.clear();h.render(rows);assert.equal(h.node('[data-report-search]').value,'');
});
test('table cells escape data, status and variance use readable labels, and empty data keeps column headers',()=>{
  const h=harness();h.render([{name:'<script>',status:'PENDING_FULFILLMENT',variance:-5}],[{label:'Item',key:'name'},{label:'Status',key:'status',type:'status'},{label:'Variance',key:'variance',type:'variance',format:value=>'₱'+value}]);
  assert.match(h.body(),/&lt;script&gt;/);assert.doesNotMatch(h.body(),/<script>/);assert.match(h.body(),/Pending fulfillment/);assert.match(h.body(),/report-table-variance decrease/);assert.match(h.body(),/↓ ₱-5/);
  h.render([]);assert.match(h.body(),/No data for this period/);assert.match(h.node('[data-report-head]').innerHTML,/Sort Cost ascending/);
  assert.equal(h.node('[data-report-footer]').hidden,true);
});
