const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createTopbarClock}=require('../public/topbar-clock');
function fixture(initial){
 let instant=new Date(initial),interval,stopped=false;
 const nodes=new Map(),events=new Map();
 const node=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',setAttribute(k,v){this[k]=v;}});return nodes.get(id);};
 const clock=createTopbarClock({document:{getElementById:node,addEventListener:(event,fn)=>events.set(event,fn)},window:{setInterval(fn,delay){assert.equal(delay,1000);interval=fn;return 1;},clearInterval(){stopped=true;},addEventListener:(event,fn)=>events.set(event,fn)},now:()=>instant});
 return {node,clock,events,tick(value){instant=new Date(value);interval();},stopped:()=>stopped};
}
test('clock uses Manila time and advances the date at Manila midnight',()=>{
 const ui=fixture('2026-11-15T15:59:59Z');
 assert.match(ui.node('topbar-date').textContent,/15/);
 assert.match(ui.node('topbar-time').textContent,/11:59:59\s*pm/i);
 ui.tick('2026-11-15T16:00:00Z');
 assert.match(ui.node('topbar-date').textContent,/16/);
 assert.match(ui.node('topbar-time').textContent,/12:00:00\s*am/i);
 assert.equal(ui.node('topbar-clock').dateTime,'2026-11-15T16:00:00.000Z');
 assert.match(ui.node('topbar-clock')['aria-label'],/Cebu time/);
});
test('clock handles Manila year rollover and refreshes after returning to the page',()=>{
 const ui=fixture('2026-12-31T15:59:59Z');
 ui.tick('2026-12-31T16:00:00Z');
 assert.match(ui.node('topbar-date').textContent,/2027/);
 assert.match(ui.node('topbar-date').textContent,/Jan/);
 ui.events.get('focus')();ui.events.get('visibilitychange')();
 ui.clock.stop();assert.equal(ui.stopped(),true);
});
