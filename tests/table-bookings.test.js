const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {createTestDatabase}=require('./helpers/postgres');
const {randomUUID}=require('node:crypto');
let db,server,cleanup,base,tables;
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
before(async()=>{
  cleanup=await createTestDatabase();({db}=require('../src/db'));await require('../src/db').ready;
  ({server}=require('../src/server'));await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port;
  tables=(await call()).body.tables;
});
after(async()=>{if(server)await new Promise(r=>server.close(r));if(db)await db.close();if(cleanup)await cleanup();});
async function call(path=`/api/public/table-bookings?date=${today}&service=LUNCH`,body,user) {
  const r=await fetch(base+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',...(user?{'x-user-id':user}:{})},...(body?{body:JSON.stringify(body)}:{})});
  return {status:r.status,body:await r.json()};
}
const draft=table=>({date:today,service:'LUNCH',tableId:table.id,name:'Guest Example',phone:'09171234567',guests:2,key:randomUUID()});

test('configured tables and rooms are public while guest details require a permitted staff station',async()=>{
  assert.equal(tables.length,14);
  assert.equal(tables.filter(t=>t.kind==='LONG'&&t.capacity===8).length,6);
  assert.equal(tables.filter(t=>t.kind==='STANDARD'&&t.capacity===4).length,6);
  assert.deepEqual(tables.filter(t=>t.kind==='ROOM').map(t=>t.capacity).sort((a,b)=>a-b),[15,25]);
  for(const t of tables)assert.deepEqual(Object.keys(t).sort(),['capacity','id','kind','name','status']);
  const path=`/api/table-bookings?date=${today}&service=LUNCH`;
  assert.equal((await call(path)).status,401);
  assert.equal((await call(path,null,'kitchen-1')).status,403);
  assert.equal((await call(path,null,'waiter-1')).status,200);
  await require('../src/table-bookings').seed(db);assert.equal((await call()).body.tables.length,14);
});

test('guest booking is retry safe and competing reservations cannot double book a slot',async()=>{
  const body=draft(tables[0]);
  const [first,second]=await Promise.all([call('/api/public/table-bookings',body),call('/api/public/table-bookings',{...body,key:randomUUID(),name:'Other Guest'})]);
  assert.deepEqual([first.status,second.status].sort(),[201,409]);
  const booked=(await db.prepare('SELECT * FROM table_bookings WHERE table_id=?').all(body.tableId))[0];
  const winningBody=first.status===201?body:{...body,key:booked.submission_key,name:'Other Guest'};
  const retry=await call('/api/public/table-bookings',winningBody);assert.equal(retry.status,201);assert.equal(retry.body.reference,booked.reference);
  assert.equal((await call('/api/public/table-bookings',{...winningBody,guests:3})).status,409);
  const publicTable=(await call()).body.tables.find(t=>t.id===body.tableId);
  assert.equal(publicTable.status,'BOOKED');assert.equal(publicTable.phone,undefined);assert.equal(publicTable.customer_name,undefined);
  const staff=(await call(`/api/table-bookings?date=${today}&service=LUNCH`,null,'waiter-1')).body.tables.find(t=>t.id===body.tableId);
  assert.equal(staff.phone,body.phone);assert.equal(staff.booking_id,booked.id);
  assert.equal((await call('/api/public/table-bookings',{...body,service:'DINNER',key:randomUUID()})).status,201);
});

test('validate capacities, dates, service, name and phone before booking',async()=>{
  const body=draft(tables[1]);
  for(const change of [{guests:tables[1].capacity+1},{guests:0},{guests:1.5},{name:' '},{phone:'not a number'},{date:'2026-02-30'},{date:'2020-01-01'},{service:'UNKNOWN'},{tableId:0},{key:'invalid'}]) {
    const result=await call('/api/public/table-bookings',{...body,...change});assert.equal(result.status,400,JSON.stringify(change));
  }
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM table_bookings WHERE table_id=?').get(body.tableId)).count,0);
});

test('waiter can seat and complete a booking, cancel booked tables, and cannot regress status',async()=>{
  const body=draft(tables[2]);assert.equal((await call('/api/public/table-bookings',body)).status,201);
  const booking=await db.prepare('SELECT id FROM table_bookings WHERE submission_key=?').get(body.key);
  const path='/api/table-bookings/'+booking.id;
  assert.equal((await call(path,{status:'SEATED'})).status,401);
  assert.equal((await call(path,{status:'SEATED'},'accountant-1')).status,403);
  assert.equal((await call(path,{status:'COMPLETED'},'waiter-1')).status,409);
  assert.equal((await call(path,{status:'SEATED'},'waiter-1')).status,200);
  assert.equal((await call(path,{status:'CANCELLED'},'waiter-1')).status,409);
  assert.equal((await call(path,{status:'COMPLETED'},'waiter-1')).status,200);
  assert.equal((await call()).body.tables.find(t=>t.id===body.tableId).status,'AVAILABLE');
  assert.equal((await call(path,{status:'SEATED'},'waiter-1')).status,409);
  const next={...body,key:randomUUID()};assert.equal((await call('/api/public/table-bookings',next)).status,201);
  const nextId=(await db.prepare('SELECT id FROM table_bookings WHERE submission_key=?').get(next.key)).id;
  assert.equal((await call('/api/table-bookings/'+nextId,{status:'CANCELLED'},'waiter-1')).status,200);
  assert.equal((await call()).body.tables.find(t=>t.id===body.tableId).status,'AVAILABLE');
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action LIKE 'TABLE_BOOKING_%'").get()).count,3);
});

test('future reservations cannot be seated early',async()=>{
  const date=new Date(Date.now()+2*86400000).toISOString().slice(0,10),body={...draft(tables[3]),date};
  assert.equal((await call('/api/public/table-bookings',body)).status,201);
  const booking=await db.prepare('SELECT id FROM table_bookings WHERE submission_key=?').get(body.key);
  assert.equal((await call('/api/table-bookings/'+booking.id,{status:'SEATED'},'waiter-1')).status,409);
  assert.equal((await call('/api/table-bookings/'+booking.id,{status:'CANCELLED'},'owner-1')).status,200);
});

test('bundles require three days notice, reserve closest combined capacity, and release together',async()=>{
  const dateAfter=days=>{const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};
  const body={date:dateAfter(3),service:'LUNCH',bundle:true,guests:50,name:'Bundle Guest',phone:'09171234567',key:randomUUID()};
  for(const days of [0,1,2])assert.equal((await call('/api/public/table-bookings',{...body,date:dateAfter(days)})).status,400);
  const booked=await call('/api/public/table-bookings',body);assert.equal(booked.status,201);
  assert.equal((await call('/api/public/table-bookings',body)).body.reference,booked.body.reference);
  const members=await db.prepare('SELECT * FROM table_bookings WHERE customer_name=?').all(body.name);
  assert.ok(members.length>1);
  const parent=members.find(b=>!b.bundle_id);assert.ok(members.every(b=>b.id===parent.id||b.bundle_id===parent.id));
  const listed=(await call(`/api/table-bookings?date=${body.date}&service=LUNCH`,null,'waiter-1')).body.tables;
  const reserved=listed.filter(t=>t.booking_id===parent.id);
  assert.equal(reserved.reduce((sum,t)=>sum+t.capacity,0),51);
  assert.ok(reserved.every(t=>t.guests===50&&t.reference===booked.body.reference&&t.bundle_size===members.length));
  const competing=await call('/api/public/table-bookings',{...body,guests:70,key:randomUUID()});assert.equal(competing.status,409);
  const individual=await call('/api/public/table-bookings',{...body,bundle:false,tableId:reserved[0].id,guests:1,key:randomUUID()});assert.equal(individual.status,409);
  assert.equal((await call('/api/table-bookings/'+members.find(b=>b.bundle_id).id,{status:'CANCELLED'},'waiter-1')).status,200);
  assert.ok((await db.prepare('SELECT status FROM table_bookings WHERE id=? OR bundle_id=?').all(parent.id,parent.id)).every(b=>b.status==='CANCELLED'));
  assert.ok((await call(`/api/public/table-bookings?date=${body.date}&service=LUNCH`)).body.tables.every(t=>t.status==='AVAILABLE'));
  assert.equal((await call('/api/public/table-bookings',{...body,guests:113,key:randomUUID()})).status,400);
  const next={...body,guests:112,key:randomUUID()};assert.equal((await call('/api/public/table-bookings',next)).status,201);
  // Move the test reservation to today to exercise seating and completion of the whole bundle.
  const all=await db.prepare('SELECT id FROM table_bookings WHERE submission_key=?').get(next.key);
  await db.prepare("UPDATE table_bookings SET status='CANCELLED' WHERE service_date=?::date AND service='DINNER'").run(today);
  await db.prepare("UPDATE table_bookings SET service_date=?::date,service='DINNER' WHERE id=? OR bundle_id=?").run(today,all.id,all.id);
  assert.equal((await call('/api/public/booking-payment/submit',{key:next.key,reference:(await db.prepare('SELECT reference FROM table_bookings WHERE id=?').get(all.id)).reference,paymentReference:'BUNDLE-PAYMENT-TEST',amount:33544})).status,200);
  assert.equal((await call('/api/booking-payments/'+all.id,{action:'CONFIRM'},'accountant-1')).status,200);
  assert.equal((await call('/api/table-bookings/'+all.id,{status:'SEATED'},'waiter-1')).status,200);
  assert.ok((await db.prepare('SELECT status FROM table_bookings WHERE id=? OR bundle_id=?').all(all.id,all.id)).every(b=>b.status==='SEATED'));
  assert.equal((await call('/api/table-bookings/'+all.id,{status:'COMPLETED'},'waiter-1')).status,200);
  assert.ok((await db.prepare('SELECT status FROM table_bookings WHERE id=? OR bundle_id=?').all(all.id,all.id)).every(b=>b.status==='COMPLETED'));
});

test('holds expire without extending on retry, release bundles, and reject late payments',async()=>{
  const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+6);
  const body={...draft(tables[0]),date:d.toISOString().slice(0,10),bundle:true,guests:50,paid:true};
  const result=await call('/api/public/table-bookings',body);assert.equal(result.status,201);assert.equal(result.body.paymentState,'AWAITING');
  assert.ok(Math.abs(Date.parse(result.body.expiresAt)-Date.now()-1800000)<10000);
  assert.equal((await call('/api/public/table-bookings',body)).body.expiresAt,result.body.expiresAt);
  const parent=await db.prepare('SELECT id FROM table_bookings WHERE submission_key=?').get(body.key);
  const credentials={key:body.key,reference:result.body.reference};
  assert.equal((await call('/api/public/booking-payment/status',{...credentials,key:randomUUID()})).status,404);
  await db.prepare("UPDATE table_bookings SET hold_expires_at=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE id=? OR bundle_id=?").run(parent.id,parent.id);
  const expired=await call('/api/public/booking-payment/status',credentials);assert.equal(expired.body.paymentState,'EXPIRED');
  assert.ok((await db.prepare('SELECT status FROM table_bookings WHERE id=? OR bundle_id=?').all(parent.id,parent.id)).every(b=>b.status==='CANCELLED'));
  assert.equal((await call('/api/public/booking-payment/submit',{...credentials,paymentReference:'LATE',amount:500})).status,409);
  assert.equal((await call('/api/booking-payments/'+parent.id,{action:'CONFIRM'},'accountant-1')).status,409);
  assert.equal((await call('/api/public/table-bookings',{...body,key:randomUUID()})).status,201);
});

test('timely payment submission holds seats for accounting, confirms once and queues accurate SMS',async t=>{
  const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+7);
  const body={...draft(tables[0]),date:d.toISOString().slice(0,10),guests:4,name:'SMS Guest'};
  const result=await call('/api/public/table-bookings',body),credentials={key:body.key,reference:result.body.reference};
  const parent=await db.prepare('SELECT id FROM table_bookings WHERE submission_key=?').get(body.key);
  const path='/api/booking-payments/'+parent.id;
  assert.equal((await call(path,{action:'CONFIRM'},'accountant-1')).status,409);
  const submission={...credentials,paymentReference:'RECEIPT-123',amount:1198};
  assert.equal((await call('/api/public/booking-payment/submit',{...submission,amount:1})).status,400);
  assert.equal((await call('/api/public/booking-payment/submit',{...submission,amount:100000})).status,400);
  assert.equal((await call('/api/public/booking-payment/status',credentials)).body.paymentState,'AWAITING');
  assert.equal((await call('/api/public/booking-payment/submit',submission)).body.paymentState,'SUBMITTED');
  assert.equal((await call('/api/public/booking-payment/submit',submission)).status,200);
  await db.prepare("UPDATE table_bookings SET hold_expires_at=CURRENT_TIMESTAMP-INTERVAL '1 hour' WHERE id=?").run(parent.id);
  assert.equal((await call('/api/public/booking-payment/status',credentials)).body.paymentState,'SUBMITTED');
  assert.equal((await call('/api/booking-payments')).status,401);
  assert.equal((await call(path,{action:'CONFIRM'},'waiter-1')).status,403);
  assert.equal((await call(path,{action:'CONFIRM'},'owner-1')).status,403);
  assert.ok((await call('/api/booking-payments',null,'accountant-1')).body.bookings.some(b=>b.id===parent.id));
  const sent=[];t.mock.method(require('../src/booking-sms'),'send',async payload=>{sent.push(payload);return {configured:true,providerId:'test-sms'};});
  assert.equal((await call(path,{action:'CONFIRM'},'accountant-1')).status,200);
  for(let i=0;i<30;i++){if((await db.prepare('SELECT status FROM booking_sms WHERE booking_id=?').get(parent.id))?.status==='SENT')break;await new Promise(r=>setTimeout(r,20));}
  assert.equal((await call(path,{action:'CONFIRM'},'accountant-1')).status,200);
  await new Promise(r=>setTimeout(r,30));assert.equal(sent.length,1);
  assert.match(sent[0].message,/Thank you SMS Guest for booking/);assert.match(sent[0].message,/4 guests/);assert.ok(sent[0].message.includes(tables[0].name+' (8 seats)'));assert.match(sent[0].message,/Lunch/);
  assert.equal((await call('/api/public/booking-payment/status',credentials)).body.paymentState,'CONFIRMED');
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='BOOKING_PAYMENT_CONFIRMED' AND entity_id=?").get(String(parent.id))).count,1);
});

test('declined payment releases seats and duplicate receipt references are blocked',async()=>{
  const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+8);
  const body={...draft(tables[0]),date:d.toISOString().slice(0,10),guests:4};
  const result=await call('/api/public/table-bookings',body),credentials={key:body.key,reference:result.body.reference};
  assert.equal((await call('/api/public/booking-payment/submit',{...credentials,paymentReference:'receipt-123',amount:1198})).status,409);
  assert.equal((await call('/api/public/booking-payment/submit',{...credentials,paymentReference:'DECLINE-TEST',amount:1198})).status,200);
  const parent=await db.prepare('SELECT id FROM table_bookings WHERE submission_key=?').get(body.key);
  assert.equal((await call('/api/booking-payments/'+parent.id,{action:'DECLINE'},'accountant-1')).status,200);
  assert.equal((await call('/api/public/booking-payment/status',credentials)).body.paymentState,'DECLINED');
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM booking_sms WHERE booking_id=?').get(parent.id)).count,0);
});

