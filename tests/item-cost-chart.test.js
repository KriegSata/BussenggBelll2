const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
function harness() {
  const nodes=new Map(),calls=[],charts=[];
  const node=key=>{
    if(!nodes.has(key))nodes.set(key,{dataset:{},events:{},attributes:{},innerHTML:'',textContent:'',
      addEventListener(name,fn){this.events[name]=fn;},setAttribute(name,value){this.attributes[name]=value;},
      replaceChildren(){this.innerHTML='';},showModal(){this.open=true;},close(){this.open=false;this.events.close?.();}});
    return nodes.get(key);
  };
  const buttons=['weekly','monthly','yearly'].map(period=>Object.assign(node(period),{dataset:{itemCostPeriod:period}}));
  let respond=async()=>({item:{name:'Chicken',unit:'kg'},priceHistory:[{purchase_request_id:1,timestamp:Date.parse('2026-11-05T19:00:00+08:00'),price:120,estimatedPrice:100,timeKnown:true,reference:'INV-1'}],start:'2026-11-05',end:'2026-11-11',note:'Actual invoice prices'});
  const state={user:{id:'owner-1'},busy:false};
  const echarts={init(element,theme,initOptions){const chart={element,initOptions,events:{},actions:[],setOption(option){this.option=option;},dispose(){this.disposed=true;},on(name,fn){this.events[name]=fn;},dispatchAction(action){this.actions.push(action);}};charts.push(chart);return chart;}};
  const context=vm.createContext({Date,echarts,attachScaledChartPointer(){}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/item-cost-chart.js'),'utf8'),context);
  const ui=context.createItemCostChart({state,$:node,$$:()=>buttons,escapeHTML:value=>String(value).replaceAll('<','&lt;').replaceAll('>','&gt;'),api:url=>{calls.push(url);return respond(url);}});
  const trigger={dataset:{itemCost:'1'},textContent:'Chicken',focus(){this.focused=true;}};
  const open=()=>node('#cost-table').events.click({target:{closest:()=>trigger}});
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  return {node,buttons,state,ui,calls,charts,open,settle,trigger,setResponse:fn=>{respond=fn;}};
}
test('SVG chart applies periods immediately, reuses cached data and restores focus on close',async()=>{
  const h=harness();h.open();await h.settle();
  assert.equal(h.node('#item-cost-dialog').open,true);assert.match(h.calls[0],/period=monthly$/);
  const chart=h.charts[0],option=chart.option;
  assert.equal(chart.initOptions.renderer,'svg');assert.equal(option.xAxis.type,'time');assert.equal(option.yAxis.position,'left');
  assert.equal(option.series.length,2);assert.equal(option.series[0].lineStyle.color,'#C2410C');
  assert.deepEqual(Array.from(option.series[1].data[0]),[Date.parse('2026-11-05T19:00:00+08:00'),100]);
  assert.match(h.node('#item-cost-data').innerHTML,/Nov 5, 2026 · 7:00 PM/);
  assert.match(h.node('#item-cost-data').innerHTML,/data-item-invoice="1"/);
  assert.equal(h.node('#item-cost-history-count').textContent,'1 invoice');
  h.buttons[0].events.click();await h.settle();assert.match(h.calls[1],/period=weekly$/);
  h.buttons[1].events.click();await h.settle();assert.equal(h.calls.length,2);
  h.buttons[2].events.click();await h.settle();assert.match(h.calls[2],/period=yearly$/);
  h.node('#item-cost-close').events.click();assert.equal(h.trigger.focused,true);assert.equal(h.charts.at(-1).disposed,true);
});
test('closed popup and previous station responses cannot display stale results',async()=>{
  const h=harness();let resolve;
  h.setResponse(()=>new Promise(done=>{resolve=done;}));h.open();
  h.node('#item-cost-close').events.click();resolve({});await h.settle();
  assert.equal(h.node('#item-cost-svg').hidden,true);
  h.open();h.state.user.id='manager-1';resolve({});await h.settle();
  assert.equal(h.node('#item-cost-svg').hidden,true);assert.equal(h.charts.length,0);
});
test('failed period changes clear old chart and values and expose retry',async()=>{
  const h=harness();h.open();await h.settle();
  h.setResponse(async()=>{throw new Error('offline');});h.buttons[0].events.click();await h.settle();
  assert.equal(h.node('#item-cost-svg').hidden,true);assert.equal(h.node('#item-cost-retry').hidden,false);
  assert.match(h.node('#item-cost-status').textContent,/offline/);assert.equal(h.node('#item-cost-status').hidden,false);
  assert.equal(h.node('#item-cost-totals').innerHTML,'');assert.equal(h.node('#item-cost-data').innerHTML,'');
});
test('missing prices retain SVG axes without inventing zero prices or estimates',()=>{
  const h=harness(),data={item:{name:'Chicken',unit:'kg'},start:'2026-11-05',end:'2026-11-11',priceHistory:[]};
  for(const priceHistory of [[],[{timestamp:Date.parse('2026-11-05'),price:null}]]){
    h.ui.draw({...data,priceHistory});
    assert.equal(h.node('#item-cost-svg').hidden,false);assert.equal(h.node('#item-cost-empty').hidden,false);
    assert.match(h.node('#item-cost-empty').textContent,/No price recorded/);
    const option=h.charts.at(-1).option;
    assert.equal(option.series[0].data.length,0);assert.equal(option.series.length,1);
    assert.equal(option.xAxis.min,Date.parse('2026-11-05T00:00:00+08:00'));
    assert.equal(option.xAxis.max,Date.parse('2026-11-11T23:59:59+08:00'));
    assert.doesNotThrow(()=>h.node('#item-cost-svg').events.keydown({key:'ArrowRight',preventDefault(){}}));
  }
  h.ui.draw({...data,priceHistory:[{timestamp:Date.parse('2026-11-05'),price:0,estimatedPrice:0}]});
  assert.equal(h.node('#item-cost-empty').hidden,true);assert.equal(h.charts.at(-1).option.series[0].data[0][1],0);
  assert.equal(h.charts.at(-1).option.series[1].data[0][1],0);
});
test('tooltip and keyboard show actual price and invoice date; unknown time is explicit',async()=>{
  const h=harness();h.open();await h.settle();const chart=h.charts[0],option=chart.option;
  assert.equal(option.tooltip.axisPointer.snap,true);
  const tooltip=option.tooltip.formatter([{seriesIndex:0,dataIndex:0}]);
  assert.match(tooltip,/Nov 5, 2026 · 7:00 PM/);assert.match(tooltip,/Price per kg: ₱120.00/);
  h.node('#item-cost-svg').events.keydown({key:'ArrowRight',preventDefault(){}});
  assert.equal(chart.actions[0].type,'showTip');assert.equal(chart.actions[0].dataIndex,0);
  assert.match(h.node('#item-cost-announcement').textContent,/₱120.00/);
  h.ui.draw({item:{name:'Chicken',unit:'kg'},start:'2026-11-05',end:'2026-11-11',priceHistory:[{timestamp:Date.parse('2026-11-05T00:00:00+08:00'),price:120,timeKnown:false}]});
  assert.match(h.charts.at(-1).option.tooltip.formatter([{seriesIndex:0,dataIndex:0}]),/Time not recorded/);
});
test('hero and side cards update purchase direction, total cost, weight and item waste by period',async()=>{
  const h=harness();h.setResponse(async url=>{const week=url.endsWith('weekly'),year=url.endsWith('yearly');return {item:{name:'Chicken',unit:'kg'},priceHistory:[],start:'2026-11-01',end:'2026-11-11',note:'',metrics:{purchaseCost:{price:week?90:100,previousPrice:95,change:week?-5:5},totalCost:week?180:year?3000:1000,totalKilograms:week?2:year?30:10,totalWastage:week?1:year?5:3,wastageScope:'Recorded for this item'}};});
  h.open();await h.settle();const month=h.node('#item-cost-totals').innerHTML;
  assert.match(month,/Purchase cost/);assert.match(month,/Increase: ₱5.00 vs previous purchase/);
  assert.match(month,/Total cost.*₱1,000.00/);assert.match(month,/10 kg purchased/);assert.match(month,/Total wastage.*3 kg/);
  h.buttons[0].events.click();assert.equal(h.node('#item-cost-totals').innerHTML,'');await h.settle();const week=h.node('#item-cost-totals').innerHTML;
  assert.match(week,/Decrease: ₱5.00 vs previous purchase/);assert.match(week,/₱180.00/);assert.match(week,/2 kg purchased/);assert.match(week,/Total wastage.*1 kg/);
  h.buttons[2].events.click();await h.settle();const year=h.node('#item-cost-totals').innerHTML;
  assert.match(year,/₱3,000.00/);assert.match(year,/30 kg purchased/);assert.match(year,/Total wastage.*5 kg/);
});
test('missing invoice attachment errors appear inside history and allow retry; reconciled entries without attachments show plain text',async()=>{
  const h=harness();h.open();await h.settle();const button={dataset:{itemInvoice:'1'},disabled:false};
  h.setResponse(async()=>{throw new Error('The attachment is unavailable on this machine.');});
  await h.node('#item-cost-data').events.click({target:{closest:()=>button}});
  assert.match(h.calls.at(-1),/api\/purchases\/1\/invoice/);assert.equal(button.disabled,false);
  assert.match(h.node('#item-cost-invoice-status').textContent,/unavailable on this machine/);
  h.setResponse(async()=>({item:{name:'Chicken',unit:'kg'},priceHistory:[{purchase_request_id:2,hasAttachment:false,timestamp:Date.parse('2026-11-06T10:00:00+08:00'),price:115,timeKnown:true,reference:'PO-RECONCILED'}],start:'2026-11-05',end:'2026-11-11',note:''}));
  h.buttons[0].events.click();await h.settle();
  assert.match(h.node('#item-cost-data').innerHTML,/PO-RECONCILED/);
  assert.doesNotMatch(h.node('#item-cost-data').innerHTML,/data-item-invoice="2"/);
});
