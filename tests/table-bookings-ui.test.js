const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {planTableBundle}=require('../public/booking-plan');
const source=fs.readFileSync(require.resolve('../public/table-bookings.js'),'utf8');
const render=source.slice(source.indexOf('  function render()'),source.indexOf('  async function load()'));
test('guest page asks for confirmation before refresh or navigation',()=>{
  let beforeUnload;
  vm.runInNewContext(source.slice(source.indexOf("if (document.querySelector('#guest-booking-root'))")),{
    document:{querySelector:()=>({})},
    window:{addEventListener(name,handler){if(name==='beforeunload')beforeUnload=handler;}},
    createTableBookings:()=>({load(){}})
  });
  const event={preventDefault(){this.prevented=true;}};
  beforeUnload(event);
  assert.equal(event.prevented,true);
  assert.equal(event.returnValue,'');
});
function show(count,staff=false,unavailable=[],remaining={}) {
  const tables=[4,4,8,15,25].map((capacity,index)=>({id:index+1,name:'Seat '+(index+1),capacity,available_seats:remaining[index+1]??(unavailable.includes(index+1)?0:capacity),kind:capacity>=15?'ROOM':capacity===8?'LONG':'STANDARD',status:unavailable.includes(index+1)?'BOOKED':'AVAILABLE'}));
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
test('initial choices are visible while additional tables start collapsed',()=>{
  const html=show(1).html;
  const [initial,extra]=html.split('<details');
  assert.equal([...initial.matchAll(/data-booking-table=/g)].length,2);
  assert.match(extra,/class="booking-more-options"\s*>/);
  assert.equal([...extra.matchAll(/data-booking-table=/g)].length,3);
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

test('matching and bundles use remaining seats instead of full table capacity',()=>{
  assert.deepEqual(show(4,false,[],{1:1,2:0,3:3}).ids,[4,5]);
  assert.deepEqual(show(2,false,[],{1:1,2:0,3:3}).ids,[3,4,5]);
  assert.match(show(2,false,[],{3:3}).html,/3 of 8 seats available/);
  const tables=[{id:1,capacity:25,available_seats:5,status:'AVAILABLE'},{id:2,capacity:25,available_seats:20,status:'AVAILABLE'}];
  assert.deepEqual(planTableBundle(tables,26),[]);
  assert.equal(planTableBundle([...tables,{id:3,capacity:4,available_seats:2,status:'AVAILABLE'}],26).length,3);
});
test('waiter retains every table with closest matches first and redundant labels removed',()=>{
  const result=show(5,true);
  assert.deepEqual(result.ids,[3,1,2,4,5]);
  assert.match(result.html,/Closest fit/);
  assert.ok(!result.html.includes('booking-kind">Long table')&&!result.html.includes('booking-kind">Table'));
  assert.match(result.html,/booking-kind">Air-conditioned room/);
});

function bookingForm(bundle=false) {
  const nodes=new Map(),field={value:'1',readOnly:false,setCustomValidity(message){this.error=message;}},submit={};
  const tables=[8,8,15,25].map((capacity,id)=>({id:id+1,name:'Table '+(id+1),capacity,available_seats:capacity,status:'AVAILABLE'}));
  let click;
  const context={planTableBundle,tables,staff:false,busy:false,selected:null,selectionSlot:null,attempt:null,depositPercentage:50,
    date:{value:'2026-11-20'},service:{value:'LUNCH',selectedIndex:0,options:[{text:'Lunch'}]},guests:{value:bundle?'30':'1'},
    form:{elements:{guests:field},reset(){},querySelector(){return submit;}},
    grid:{addEventListener(_name,fn){click=fn;}},dialog:{showModal(){}},escape:String,today:()=> '2026-11-16',error(){},
    $:selector=>{if(!nodes.has(selector))nodes.set(selector,{});return nodes.get(selector);}};
  vm.createContext(context);
  const update=source.slice(source.indexOf('  function updatePaymentRequirement()'),source.indexOf("  form.elements.guests.addEventListener"));
  const open=source.slice(source.indexOf("  grid.addEventListener('click'"),source.indexOf('  function lock('));
  vm.runInContext(update+open,context);
  click({target:{closest:()=>({dataset:{bookingTable:bundle?'bundle':'1'}})}});
  return {context,field,nodes,submit};
}

test('guest can edit party size after opening a table and deposit follows the new count',()=>{
  const {context,field,nodes}=bookingForm();
  assert.equal(field.readOnly,false);assert.equal(field.max,8);
  field.value='4';vm.runInContext('updatePaymentRequirement()',context);
  assert.equal(field.error,'');assert.match(nodes.get('[data-booking-payment]').textContent,/1,098/);
  field.value='9';vm.runInContext('updatePaymentRequirement()',context);
  assert.match(field.error,/Only 8 seats/);
  field.value='3';vm.runInContext('updatePaymentRequirement()',context);
  assert.equal(field.error,'');assert.equal(nodes.get('[data-booking-payment]').hidden,true);
});

test('bundle party size can grow beyond its initial allocation and updates the plan',()=>{
  const {context,field,nodes}=bookingForm(true);
  assert.equal(field.readOnly,false);assert.equal(field.min,26);assert.equal(field.max,112);
  field.value='50';vm.runInContext('updatePaymentRequirement()',context);
  assert.equal(field.error,'');assert.match(nodes.get('[data-booking-details]').textContent,/56 seats available/);
  field.value='60';vm.runInContext('updatePaymentRequirement()',context);
  assert.match(field.error,/Not enough seats/);
});
test('guest quote follows the configured deposit percentage including no-deposit bookings',()=>{
  const {context,field,nodes,submit}=bookingForm();field.value='4';context.depositPercentage=25;
  vm.runInContext('updatePaymentRequirement()',context);
  assert.match(nodes.get('[data-booking-payment]').textContent,/25%/);assert.match(nodes.get('[data-booking-payment]').textContent,/549\.00/);
  context.depositPercentage=0;vm.runInContext('updatePaymentRequirement()',context);
  assert.equal(nodes.get('[data-booking-payment]').hidden,true);assert.equal(submit.textContent,'Submit booking for approval');
});
