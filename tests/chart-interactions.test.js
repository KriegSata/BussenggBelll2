const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
function harness(zoom=1.25){
  const handlers={},actions=[];
  const element={currentCSSZoom:zoom,addEventListener(name,fn){handlers[name]=fn;},getBoundingClientRect:()=>({left:100,top:50,width:500,height:250})};
  const chart={getWidth:()=>400,getHeight:()=>200,containPixel:(_finder,[x,y])=>x>=0&&x<=400&&y>=0&&y<=200,dispatchAction:action=>actions.push(action)};
  const context=vm.createContext({Number,Math,getComputedStyle:()=>({zoom:'1.25'}),document:{documentElement:{}}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/chart-interactions.js'),'utf8'),context);
  context.attachScaledChartPointer(element,()=>chart);
  return {handlers,actions,element};
}
test('desktop 125% pointer coordinates are mapped into chart pixels for accurate tooltips',()=>{
  const h=harness();let stopped=false;
  h.handlers.mousemove({clientX:350,clientY:175,stopPropagation(){stopped=true;}});
  assert.equal(stopped,true);assert.equal(h.actions[0].type,'showTip');assert.equal(h.actions[0].x,200);assert.equal(h.actions[0].y,100);
  h.handlers.mouseleave();assert.equal(h.actions.at(-1).type,'hideTip');
});
test('unscaled mobile and print interactions keep the chart library’s native handling',()=>{
  const h=harness(1);let stopped=false;
  h.handlers.mousemove({clientX:350,clientY:175,stopPropagation(){stopped=true;}});
  assert.equal(stopped,false);assert.equal(h.actions.length,0);
});
test('scaled touch coordinates and older-browser fallback use the same mapping and hide outside the plot',()=>{
  const h=harness(undefined);h.element.currentCSSZoom=undefined;
  h.handlers.touchstart({touches:[{clientX:350,clientY:175}],stopPropagation(){}});
  assert.equal(h.actions[0].type,'showTip');assert.equal(h.actions[0].x,200);
  h.handlers.pointermove({clientX:50,clientY:175,stopPropagation(){}});
  assert.equal(h.actions.at(-1).type,'hideTip');assert.equal(h.actions.at(-2).currTrigger,'leave');
});
