const {test,before,after,mock}=require('node:test');
const assert=require('node:assert/strict');
const {createTestDatabase}=require('./helpers/postgres');
const {randomUUID}=require('node:crypto');
let db,server,cleanup,base,tables;
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
before(async()=>{
  // Keep same-day lifecycle fixtures within operating hours regardless of when tests run.
  const calendar=require('../src/booking-calendar'),validate=calendar.validateVisit;
  mock.method(calendar,'validateVisit',(db,date,service,time)=>validate(db,date,service,time,new Date(today+'T10:00:00+08:00')));
  process.env.BOOKING_SMS_PROVIDER='';
  cleanup=await createTestDatabase();({db}=require('../src/db'));await require('../src/db').ready;
  ({server}=require('../src/server'));await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port;
  tables=(await call()).body.tables;
});
after(async()=>{if(server)await new Promise(r=>server.close(r));if(db)await db.close();if(cleanup)await cleanup();});
async function call(path=`/api/public/table-bookings?date=${today}&service=LUNCH`,body,user) {
  const r=await fetch(base+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',...(user?{'x-user-id':user}:{})},...(body?{body:JSON.stringify(body)}:{})});
  return {status:r.status,body:await r.json()};
}
const draft=table=>({date:today,service:'LUNCH',tableId:table.id,name:'Guest Example',phone:'09171234567',guests:2,arrivalTime:'12:30',paymentMethod:'CARD',key:randomUUID()});

test('configured tables and rooms are public while guest details require a permitted staff station',async()=>{
  assert.equal(tables.length,14);
  assert.equal(tables.filter(t=>t.kind==='LONG'&&t.capacity===8).length,6);
  assert.equal(tables.filter(t=>t.kind==='STANDARD'&&t.capacity===4).length,6);
  assert.deepEqual(tables.filter(t=>t.kind==='ROOM').map(t=>t.capacity).sort((a,b)=>a-b),[15,25]);
  for(const t of tables)assert.deepEqual(Object.keys(t).sort(),['available_seats','capacity','id','kind','name','reserved_seats','status']);
  const path=`/api/table-bookings?date=${today}&service=LUNCH`;
  assert.equal((await call(path)).status,401);
  assert.equal((await call(path,null,'kitchen-1')).status,403);
  assert.equal((await call(path,null,'waiter-1')).status,200);
  await require('../src/table-bookings').seed(db);assert.equal((await call()).body.tables.length,14);
});

test('guest booking is retry safe and competing reservations cannot double book a slot',async()=>{
  const body={...draft(tables[0]),guests:5};
  const [first,second]=await Promise.all([call('/api/public/table-bookings',body),call('/api/public/table-bookings',{...body,key:randomUUID(),name:'Other Guest'})]);
  assert.deepEqual([first.status,second.status].sort(),[201,409]);
  const booked=(await db.prepare('SELECT * FROM table_bookings WHERE table_id=?').all(body.tableId))[0];
  const winningBody=first.status===201?body:{...body,key:booked.submission_key,name:'Other Guest'};
  const retry=await call('/api/public/table-bookings',winningBody);assert.equal(retry.status,201);assert.equal(retry.body.reference,booked.reference);
  assert.equal((await call('/api/public/table-bookings',{...winningBody,guests:3})).status,409);
  const publicTable=(await call()).body.tables.find(t=>t.id===body.tableId);
  assert.equal(publicTable.status,'AVAILABLE');assert.equal(publicTable.available_seats,3);assert.equal(publicTable.phone,undefined);assert.equal(publicTable.customer_name,undefined);
  const staff=(await call(`/api/table-bookings?date=${today}&service=LUNCH`,null,'waiter-1')).body.tables.find(t=>t.id===body.tableId);
  assert.equal(staff.bookings[0].phone,body.phone);assert.equal(staff.bookings[0].booking_id,booked.id);assert.equal(staff.bookings[0].arrival_time,'12:30');
  assert.equal((await call('/api/public/table-bookings',{...body,service:'DINNER',arrivalTime:'18:30',key:randomUUID()})).status,201);
});

test('validate capacities, dates, service, name and phone before booking',async()=>{
  const body=draft(tables[1]);
  for(const change of [{guests:tables[1].capacity+1},{guests:0},{guests:1.5},{name:' '},{phone:'not a number'},{date:'2026-02-30'},{date:'2020-01-01'},{service:'UNKNOWN'},{tableId:0},{key:'invalid'},{paymentMethod:undefined},{paymentMethod:'CASH'},{arrivalTime:undefined},{arrivalTime:'25:00'},{arrivalTime:'12:90'},{arrivalTime:'12:00:00'}]) {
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
  assert.equal((await call(path,{status:'SEATED'},'waiter-1')).status,409);
  assert.equal((await call('/api/booking-payments/'+booking.id,{action:'CONFIRM'},'accountant-1')).status,200);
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
  const body={date:dateAfter(3),service:'LUNCH',bundle:true,guests:50,name:'Bundle Guest',phone:'09171234567',arrivalTime:'12:30',paymentMethod:'CARD',key:randomUUID()};
  for(const days of [0,1,2])assert.equal((await call('/api/public/table-bookings',{...body,date:dateAfter(days)})).status,400);
  const booked=await call('/api/public/table-bookings',body);assert.equal(booked.status,201);
  assert.equal((await call('/api/public/table-bookings',body)).body.reference,booked.body.reference);
  const members=await db.prepare('SELECT * FROM table_bookings WHERE customer_name=?').all(body.name);
  assert.ok(members.length>1);
  const parent=members.find(b=>!b.bundle_id);assert.ok(members.every(b=>b.id===parent.id||b.bundle_id===parent.id));
  const listed=(await call(`/api/table-bookings?date=${body.date}&service=LUNCH`,null,'waiter-1')).body.tables;
  const reserved=listed.filter(t=>t.bookings.some(b=>b.booking_id===parent.id));
  assert.equal(reserved.reduce((sum,t)=>sum+t.capacity,0),51);
  assert.ok(reserved.every(t=>t.bookings.some(b=>b.guests===50&&b.reference===booked.body.reference&&b.bundle_size===members.length)));
  const competing=await call('/api/public/table-bookings',{...body,guests:70,key:randomUUID()});assert.equal(competing.status,409);
  assert.equal(reserved.reduce((sum,t)=>sum+t.reserved_seats,0),50);
  const spare=reserved.find(t=>t.available_seats>0);assert.ok(spare);
  const individualBody={...body,bundle:false,tableId:spare.id,guests:1,key:randomUUID()};
  const individual=await call('/api/public/table-bookings',individualBody);assert.equal(individual.status,201);
  const individualId=(await db.prepare('SELECT id FROM table_bookings WHERE submission_key=?').get(individualBody.key)).id;
  await call('/api/table-bookings/'+individualId,{status:'CANCELLED'},'waiter-1');
  assert.equal((await call('/api/table-bookings/'+members.find(b=>b.bundle_id).id,{status:'CANCELLED'},'waiter-1')).status,200);
  assert.ok((await db.prepare('SELECT status FROM table_bookings WHERE id=? OR bundle_id=?').all(parent.id,parent.id)).every(b=>b.status==='CANCELLED'));
  assert.ok((await call(`/api/public/table-bookings?date=${body.date}&service=LUNCH`)).body.tables.every(t=>t.status==='AVAILABLE'));
  assert.equal((await call('/api/public/table-bookings',{...body,guests:113,key:randomUUID()})).status,400);
  const next={...body,guests:112,key:randomUUID()};assert.equal((await call('/api/public/table-bookings',next)).status,201);
  // Move the test reservation to today to exercise seating and completion of the whole bundle.
  const all=await db.prepare('SELECT id FROM table_bookings WHERE submission_key=?').get(next.key);
  await db.prepare("UPDATE table_bookings SET status='CANCELLED' WHERE service_date=?::date AND service='DINNER'").run(today);
  await db.prepare("UPDATE table_bookings SET service_date=?::date,service='DINNER' WHERE id=? OR bundle_id=?").run(today,all.id,all.id);
  assert.equal((await call('/api/public/booking-payment/submit',{key:next.key,reference:(await db.prepare('SELECT reference FROM table_bookings WHERE id=?').get(all.id)).reference,paymentMethod:'GCASH',paymentReference:'BUNDLE-PAYMENT-TEST',amount:33544})).status,200);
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
  assert.equal((await call('/api/public/booking-payment/submit',{...credentials,paymentMethod:'GCASH',paymentReference:'LATE',amount:500})).status,409);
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
  const submission={...credentials,paymentMethod:'GCASH',paymentReference:'RECEIPT-123',amount:1198};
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
  assert.match(sent[0].message,/Thank you SMS Guest for booking/);assert.match(sent[0].message,/4 guests/);assert.ok(sent[0].message.includes(tables[0].name+' (4 reserved seats of 8)'));assert.match(sent[0].message,/Lunch/);assert.match(sent[0].message,/12:30/);
  assert.equal((await call('/api/public/booking-payment/status',credentials)).body.paymentState,'CONFIRMED');
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='BOOKING_PAYMENT_CONFIRMED' AND entity_id=?").get(String(parent.id))).count,1);
});

test('declined payment releases seats and duplicate receipt references are blocked',async()=>{
  const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+8);
  const body={...draft(tables[0]),date:d.toISOString().slice(0,10),guests:4};
  const result=await call('/api/public/table-bookings',body),credentials={key:body.key,reference:result.body.reference};
  assert.equal((await call('/api/public/booking-payment/submit',{...credentials,paymentMethod:'GCASH',paymentReference:'receipt-123',amount:1198})).status,409);
  assert.equal((await call('/api/public/booking-payment/submit',{...credentials,paymentMethod:'GCASH',paymentReference:'DECLINE-TEST',amount:1198})).status,200);
  const parent=await db.prepare('SELECT id FROM table_bookings WHERE submission_key=?').get(body.key);
  assert.equal((await call('/api/booking-payments/'+parent.id,{action:'DECLINE'},'accountant-1')).status,200);
  assert.equal((await call('/api/public/booking-payment/status',credentials)).body.paymentState,'DECLINED');
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM booking_sms WHERE booking_id=?').get(parent.id)).count,0);
});

test('shared tables count each party, prevent overselling, and release only the affected seats',async()=>{
  const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+10);
  const date=d.toISOString().slice(0,10),table=tables.find(t=>t.capacity===8);
  const body={...draft(table),date,guests:3,name:'First Party',arrivalTime:'12:15'};
  assert.equal((await call('/api/public/table-bookings',body)).status,201);
  const competitors=await Promise.all(['Second Party','Third Party'].map(name=>call('/api/public/table-bookings',{...body,name,arrivalTime:'13:45',key:randomUUID()})));
  assert.deepEqual(competitors.map(r=>r.status).sort(),[201,409]);
  let listed=(await call(`/api/public/table-bookings?date=${date}&service=LUNCH`)).body.tables.find(t=>t.id===table.id);
  assert.equal(listed.reserved_seats,6);assert.equal(listed.available_seats,2);
  const last={...body,guests:2,name:'Last Party',key:randomUUID()};
  assert.equal((await call('/api/public/table-bookings',last)).status,201);
  assert.equal((await call('/api/public/table-bookings',{...body,guests:1,key:randomUUID()})).status,409);
  const staff=(await call(`/api/table-bookings?date=${date}&service=LUNCH`,null,'waiter-1')).body.tables.find(t=>t.id===table.id);
  assert.equal(staff.bookings.length,3);
  assert.equal(staff.bookings.find(b=>b.customer_name==='First Party').arrival_time,'12:15');
  assert.ok(staff.bookings.some(b=>b.arrival_time==='13:45'));
  const first=staff.bookings.find(b=>b.customer_name==='First Party');
  await call('/api/table-bookings/'+first.booking_id,{status:'CANCELLED'},'waiter-1');
  listed=(await call(`/api/public/table-bookings?date=${date}&service=LUNCH`)).body.tables.find(t=>t.id===table.id);
  assert.equal(listed.available_seats,3);assert.equal(listed.reserved_seats,5);
  assert.equal(listed.bookings,undefined);
});

test('expiring a shared-table hold preserves the other party and restores only held seats',async()=>{
  const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+11);
  const date=d.toISOString().slice(0,10),table=tables.find(t=>t.capacity===8);
  const body={...draft(table),date,guests:4};
  const hold=await call('/api/public/table-bookings',body);assert.equal(hold.status,201);
  const other={...body,guests:3,key:randomUUID()};
  assert.equal((await call('/api/public/table-bookings',other)).status,201);
  await db.prepare("UPDATE table_bookings SET hold_expires_at=CURRENT_TIMESTAMP-INTERVAL '1 minute' WHERE submission_key=?").run(body.key);
  const available=(await call(`/api/public/table-bookings?date=${date}&service=LUNCH`)).body.tables.find(t=>t.id===table.id);
  assert.equal(available.available_seats,5);assert.equal(available.reserved_seats,3);
  assert.equal((await db.prepare('SELECT status FROM table_bookings WHERE submission_key=?').get(other.key)).status,'BOOKED');
});

test('existing bundle migration allocates actual guests once and is repeatable',async()=>{
  await db.withSession(true,async()=>{
    await db.exec('BEGIN');
    try {
      await db.exec('ALTER TABLE table_bookings ALTER COLUMN reserved_seats DROP NOT NULL');
      await db.prepare('UPDATE table_bookings SET reserved_seats=NULL WHERE customer_name=?').run('Bundle Guest');
      await require('../src/table-bookings').install(db);
      const members=await db.prepare('SELECT b.id,b.bundle_id,b.guests,b.reserved_seats,t.capacity FROM table_bookings b JOIN dining_tables t ON t.id=b.table_id WHERE customer_name=? ORDER BY b.id').all('Bundle Guest');
      for(const parent of members.filter(b=>!b.bundle_id)) {
        const group=members.filter(b=>b.id===parent.id||b.bundle_id===parent.id);
        assert.equal(group.reduce((sum,b)=>sum+b.reserved_seats,0),parent.guests);
        assert.ok(group.every(b=>b.reserved_seats<=b.capacity));
      }
      await require('../src/table-bookings').install(db);
      assert.equal((await db.prepare('SELECT SUM(reserved_seats) AS seats FROM table_bookings WHERE customer_name=?').get('Bundle Guest')).seats,members.reduce((sum,b)=>sum+b.reserved_seats,0));
    } finally {await db.exec('ROLLBACK');}
  });
});

test('accountant can retry rejected SMS parts and must acknowledge uncertain delivery',async t=>{
  process.env.BOOKING_SMS_PROVIDER='smsapiph';t.after(()=>{process.env.BOOKING_SMS_PROVIDER='';});
  const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+12);
  const body={...draft(tables[0]),date:d.toISOString().slice(0,10),guests:4,name:'Segmented Booking'};
  const booked=await call('/api/public/table-bookings',body);assert.equal(booked.status,201);
  const parent=await db.prepare('SELECT id FROM table_bookings WHERE submission_key=?').get(body.key);
  await call('/api/public/booking-payment/submit',{key:body.key,reference:booked.body.reference,paymentMethod:'GCASH',paymentReference:'SEGMENT-PAYMENT',amount:1198});
  const sent=[];
  t.mock.method(require('../src/booking-sms'),'send',async payload=>{
    sent.push(payload.message);
    if(sent.length===2)throw Object.assign(new Error('SMS provider returned HTTP 429. Wait before retrying.'),{rejected:true});
    return {configured:true,accepted:true};
  });
  await call('/api/booking-payments/'+parent.id,{action:'CONFIRM'},'accountant-1');
  async function waitStatus(status) {
    for(let i=0;i<100;i++) {
      const row=await db.prepare('SELECT * FROM booking_sms WHERE booking_id=?').get(parent.id);
      if(row?.status===status)return row;
      await new Promise(r=>setTimeout(r,20));
    }
    assert.fail('SMS did not reach '+status);
  }
  const failed=await waitStatus('FAILED');assert.equal(failed.segments_sent,1);assert.match(failed.last_error,/429/);
  const inbox=(await call('/api/booking-payments',null,'accountant-1')).body.bookings.find(b=>b.id===parent.id);
  assert.equal(inbox.segments_total,2);assert.equal(inbox.segments_sent,1);assert.match(inbox.sms_error,/429/);
  const path='/api/booking-payments/'+parent.id+'/sms';
  assert.equal((await call(path,{},'waiter-1')).status,403);
  assert.equal((await call(path,{},'accountant-1')).status,200);
  const accepted=await waitStatus('SENT');assert.equal(accepted.segments_sent,2);assert.equal(sent.length,3);
  assert.equal(sent[1],sent[2]);assert.ok(sent.every(message=>Array.from(message).length<=160));
  assert.equal((await call(path,{},'accountant-1')).status,409);
  await db.prepare("UPDATE booking_sms SET status='UNKNOWN' WHERE booking_id=?").run(parent.id);
  assert.equal((await call(path,{},'accountant-1')).status,409);
  assert.equal((await call(path,{retryUncertain:true},'accountant-1')).status,200);
  await waitStatus('SENT');assert.equal(sent.length,3);
});

