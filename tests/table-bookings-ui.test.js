const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {planTableBundle}=require('../public/booking-plan');
const source=fs.readFileSync(require.resolve('../public/table-bookings.js'),'utf8');
const render=source.slice(source.indexOf('  function render()'),source.indexOf('  async function load()'));
function show(count,staff=false,unavailable=[]) {
  const tables=[4,4,8,15,25].map((capacity,index)=>({id:index+1,name:'Seat '+(index+1),capacity,kind:capacity>=15?'ROOM':capacity===8?'LONG':'STANDARD',status:unavailable.includes(index+1)?'BOOKED':'AVAILABLE'}));
  const context={tables,planTableBundle,bundleDate:()=> '2026-11-19',guests:{value:String(count)},staff,date:{value:'2026-11-19'},service:{value:'LUNCH',selectedIndex:0,options:[{text:'Lunch'}]},grid:{},status:{},labels:{AVAILABLE:'Available',BOOKED:'Booked'},escape:String,today:()=> '2026-11-16'};
  vm.runInNewContext(render+';render();',context);
  return {ids:[...context.grid.innerHTML.matchAll(/data-booking-table="(\d+)"/g)].map(m=>Number(m[1])),html:context.grid.innerHTML,status:context.status.textContent};
}
test('guests can choose larger tables with closest fitting capacity first',()=>{
  assert.deepEqual(show(1).ids,[1,2,3,4,5]);
  assert.deepEqual(show(4).ids,[1,2,3,4,5]);
  assert.deepEqual(show(5).ids,[3,4,5]);
  assert.deepEqual(show(8).ids,[3,4,5]);
  assert.deepEqual(show(9).ids,[4,5]);
  assert.deepEqual(show(16).ids,[5]);
  assert.deepEqual(show(25).ids,[5]);
  assert.deepEqual(show(3,false,[1,2]).ids,[3,4,5]);
  assert.deepEqual(show(9,false,[4]).ids,[5]);
  assert.match(show(5).html,/<span class="booking-capacity">Good for 8 pax<\/span>/);
});
test('unavailable or invalid matches do not offer an unsuitable table',()=>{
  for(const count of [0,1.5,113,''])assert.deepEqual(show(count).ids,[]);
  assert.deepEqual(show(25,false,[5]).ids,[]);
  assert.match(show(25,false,[5]).html,/No available table or room fits/);
});
test('large groups get a combined bundle with the advance notice rule',()=>{
  const result=show(50);
  assert.match(result.html,/data-booking-table="bundle"/);
  assert.match(result.html,/50 guests/);
  assert.match(result.status,/3 days in advance/);
});
test('bundle allocation minimizes spare seats, then the number of tables',()=>{
  const tables=[4,4,8,15,25].map((capacity,id)=>({id,capacity,status:'AVAILABLE'}));
  assert.equal(planTableBundle(tables,26).reduce((sum,t)=>sum+t.capacity,0),27);
  assert.deepEqual(planTableBundle(tables,40).map(t=>t.capacity),[15,25]);
  assert.deepEqual(planTableBundle(tables,57),[]);
  assert.deepEqual(planTableBundle(tables.map(t=>({...t,status:'BOOKED'})),26),[]);
});
test('waiter retains every table with closest matches first and redundant labels removed',()=>{
  const result=show(5,true);
  assert.deepEqual(result.ids,[3,1,2,4,5]);
  assert.match(result.html,/Closest fit/);
  assert.ok(!result.html.includes('booking-kind">Long table')&&!result.html.includes('booking-kind">Table'));
  assert.match(result.html,/booking-kind">Air-conditioned room/);
});
