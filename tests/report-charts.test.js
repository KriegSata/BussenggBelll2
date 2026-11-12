const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
function harness() {
  const nodes=new Map(),charts=[];
  const node=selector=>{
    if(!nodes.has(selector)){
      const attributes={},section={open:true,addEventListener(name,fn){this[name]=fn;}};
      const svg={setAttribute(name,value){attributes[name]=value;}};
      nodes.set(selector,{clientWidth:420,events:{},attributes,section,textContent:'',hidden:false,
        addEventListener(name,fn){this.events[name]=fn;},closest:()=>section,querySelector:()=>svg,replaceChildren(){this.cleared=true;}});
    }
    return nodes.get(selector);
  };
  const echarts={init(element,theme,initOptions){const chart={element,initOptions,actions:[],events:{},setOption(option){this.option=option;},resize(){this.resized=true;},getWidth:()=>420,getHeight:()=>250,on(name,fn){this.events[name]=fn;},dispatchAction(action){this.actions.push(action);},dispose(){this.disposed=true;}};charts.push(chart);return chart;}};
  const context=vm.createContext({echarts,Date,attachScaledChartPointer(){}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/report-charts.js'),'utf8'),context);
  const ui=context.createReportCharts({$:node,$$:()=>[],kg:value=>value+' kg',escapeHTML:value=>String(value).replaceAll('<','&lt;').replaceAll('>','&gt;')});
  return {ui,node,charts};
}
const range={start:'2026-11-05',end:'2026-11-11'};
test('both reports use accessible SVG charts, preserve their units and sort actual values without mutating inputs',()=>{
  const h=harness(),dishes=[{name:'<Rice>',total_kilos:2},{name:'Chicken',total_kilos:4}],days=[{date:'2026-11-09',total_kilos:4},{date:'2026-11-08',total_kilos:2}];
  h.ui.render({wasteByDish:dishes,wasteByTime:days},range);
  const [bar,line]=h.charts;
  assert.equal(bar.initOptions.renderer,'svg');assert.equal(line.initOptions.renderer,'svg');
  assert.equal(bar.option.series[0].type,'bar');assert.equal(line.option.series[0].type,'line');
  assert.equal(bar.option.series[0].itemStyle.color,'#C2410C');assert.equal(line.option.series[0].lineStyle.color,'#C2410C');
  assert.deepEqual(Array.from(bar.option.yAxis.data),['Chicken','<Rice>']);
  assert.equal(line.option.series[0].data[0][0],Date.parse('2026-11-08T00:00:00+08:00'));
  assert.equal(line.option.xAxis.min,Date.parse(range.start+'T00:00:00+08:00'));
  assert.equal(line.option.xAxis.max,Date.parse(range.end+'T23:59:59+08:00'));
  assert.equal(dishes[0].name,'<Rice>');assert.equal(days[0].date,'2026-11-09');
  assert.match(bar.option.tooltip.formatter([{dataIndex:1}]),/&lt;Rice&gt;/);
  assert.equal(line.option.tooltip.formatter([{dataIndex:0}]),'2026-11-08<br>2 kg');
  assert.equal(h.node('#waste-chart').attributes.role,'img');assert.match(h.node('#waste-trend-chart').attributes['aria-label'],/2026-11-08: 2 kg/);
});
test('empty periods keep the grids and date axis; invalid dates do not become fabricated points',()=>{
  const h=harness();h.ui.render({wasteByDish:[],wasteByTime:[{date:'<script>',total_kilos:100}]},range);
  assert.equal(h.charts.length,2);
  for(const chart of h.charts)assert.equal(chart.option.series[0].data.length,0);
  assert.equal(h.node('#waste-chart-empty').hidden,false);assert.equal(h.node('#waste-trend-chart-empty').hidden,false);
  assert.match(h.node('#waste-trend-chart').attributes['aria-label'],/No waste recorded/);
  assert.doesNotThrow(()=>h.node('#waste-chart').events.keydown({key:'End',preventDefault(){}}));
});
test('charts update existing instances by period, defer closed sections and dispose on station changes',()=>{
  const h=harness();h.node('#waste-trend-chart').section.open=false;
  h.ui.render({wasteByDish:[{name:'Chicken',total_kilos:2}],wasteByTime:[]},range);
  assert.equal(h.charts.length,1);
  h.ui.render({wasteByDish:[{name:'Rice',total_kilos:9}],wasteByTime:[{date:'2026-11-08',total_kilos:3}]},{start:'2026-10-13',end:range.end});
  assert.equal(h.charts.length,1);assert.equal(h.charts[0].option.series[0].data[0],9);
  const section=h.node('#waste-trend-chart').section;section.open=true;section.toggle();
  assert.equal(h.charts.length,2);assert.equal(h.charts[1].option.series[0].data[0][1],3);
  h.node('#waste-trend-chart').events.keydown({key:'End',preventDefault(){}});
  assert.equal(h.charts[1].actions[0].type,'showTip');assert.equal(h.node('#waste-trend-chart-announcement').textContent,'2026-11-08: 3 kg');
  h.ui.clear();assert.ok(h.charts.every(chart=>chart.disposed));assert.equal(h.node('#waste-chart').cleared,true);
});
