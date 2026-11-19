const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createTestDatabase}=require('./helpers/postgres');
const calendar=require('../src/booking-calendar');
let db,server,cleanup,base;
const future=new Date();future.setUTCDate(future.getUTCDate()+10);
while(['12-25','01-01'].includes(future.toISOString().slice(5,10)))future.setUTCDate(future.getUTCDate()+1);
const date=future.toISOString().slice(0,10),month=date.slice(0,7);
before(async()=>{process.env.BOOKING_SMS_PROVIDER='';cleanup=await createTestDatabase();({db}=require('../src/db'));await require('../src/db').ready;({server}=require('../src/server'));await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port;});
after(async()=>{if(server)await new Promise(r=>server.close(r));if(db)await db.close();if(cleanup)await cleanup();});
async function call(path,body,user){const response=await fetch(base+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',...(user?{'x-user-id':user}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,body:await response.json()};}
const calendarPath=`/api/public/booking-calendar?month=${month}&service=LUNCH`;
test('booking levels use seat occupancy and exact thresholds',()=>{assert.equal(calendar.level(0,112),'LOW');assert.equal(calendar.level(39,100),'LOW');assert.equal(calendar.level(40,100),'MEDIUM');assert.equal(calendar.level(74,100),'MEDIUM');assert.equal(calendar.level(75,100),'HIGH');});
test('default hours and annual closures match the restaurant schedule',()=>{assert.equal(calendar.operating('2027-12-25','LUNCH').open,false);assert.equal(calendar.operating('2028-01-01','DINNER').open,false);assert.deepEqual(calendar.operating('2027-02-10','LUNCH'),{open:true,label:'Open',start:'11:00',end:'14:00'});assert.equal(calendar.operating('2027-02-10','DINNER').end,'21:00');});
test('public calendar contains aggregate seats, valid dates and no private booking fields',async()=>{const result=await call(calendarPath);assert.equal(result.status,200);const day=result.body.days.find(day=>day.date===date);assert.equal(day.capacity,112);assert.equal(day.level,'LOW');assert.equal(day.reserved,0);assert.equal(day.start,'11:00');assert.ok(!JSON.stringify(result.body).includes('submission_key'));for(const query of ['month=2026-13&service=LUNCH','month=nope&service=LUNCH','month=2026-11&service=UNKNOWN'])assert.equal((await call('/api/public/booking-calendar?'+query)).status,400);});
test('calendar distinguishes services, counts active holds, and releases expired reservations',async()=>{
  const tables=(await call(`/api/public/table-bookings?date=${date}&service=LUNCH`)).body.tables;
  async function book(table){return call('/api/public/table-bookings',{date,service:'LUNCH',tableId:table.id,guests:table.capacity,name:'Calendar Test',phone:'09171234567',arrivalTime:'12:00',key:randomUUID()});}
  for(const table of tables.filter(t=>t.kind==='LONG'))assert.equal((await book(table)).status,201);
  assert.equal((await call(calendarPath)).body.days.find(d=>d.date===date).level,'MEDIUM');
  for(const table of tables.filter(t=>t.kind==='ROOM'))assert.equal((await book(table)).status,201);
  let day=(await call(calendarPath)).body.days.find(d=>d.date===date);assert.equal(day.reserved,88);assert.equal(day.level,'HIGH');
  assert.equal((await call(calendarPath.replace('LUNCH','DINNER'))).body.days.find(d=>d.date===date).reserved,0);
  await db.prepare("UPDATE table_bookings SET hold_expires_at=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE service_date=?::date").run(date);
  assert.equal((await call(calendarPath)).body.days.find(d=>d.date===date).reserved,0);
});
test('override schedule is restricted, validated, durable, and rejects concurrent edits',async()=>{
  assert.equal((await call('/api/booking-schedule')).status,401);assert.equal((await call('/api/booking-schedule',null,'waiter-1')).status,403);
  const original=(await call('/api/booking-schedule',null,'owner-1')).body;
  assert.equal((await call('/api/booking-schedule',{...original,annualClosedDates:['02-30']},'owner-1')).status,400);
  const config=structuredClone(original);config.closedDates=[date];config.weekly[1].LUNCH={start:'12:00',end:'13:00'};
  assert.equal((await call('/api/booking-schedule',config,'manager-1')).status,200);
  assert.equal((await call('/api/booking-schedule',original,'owner-1')).status,409);
  assert.equal((await call(calendarPath)).body.days.find(d=>d.date===date).open,false);
  const table=(await call(`/api/public/table-bookings?date=${date}&service=LUNCH`)).body.tables[0];
  const draft={date,service:'LUNCH',tableId:table.id,guests:1,name:'Closed Test',phone:'09171234567',arrivalTime:'12:00',key:randomUUID()};
  assert.equal((await call('/api/public/table-bookings',draft)).status,400);
  const current=(await call('/api/booking-schedule',null,'owner-1')).body;
  assert.equal((await call('/api/booking-schedule',{...original,revision:current.revision},'owner-1')).status,200);
  for(const [service,arrivalTime] of [['LUNCH','10:59'],['LUNCH','14:01'],['DINNER','16:59'],['DINNER','21:01']])assert.equal((await call('/api/public/table-bookings',{...draft,service,arrivalTime,key:randomUUID()})).status,400);
});
