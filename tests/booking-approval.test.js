const {test,mock}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const calendar=require('../src/booking-calendar');
const bookings=require('../src/table-bookings');

test('new bookings require a method and Accounting approval with or without a deposit',async()=>{
  let percentage=50,inserted;
  mock.method(calendar,'schedule',async()=>({depositPercentage:percentage}));
  mock.method(calendar,'validateVisit',async()=>{});
  const db={prepare(sql){return {
    async run(){},
    async all(){return sql.includes('FROM dining_tables t LEFT JOIN')?[{id:1,capacity:8,available_seats:8}]:[];},
    async get(...args){
      if(sql.includes('AS deadline'))return {deadline:new Date(Date.now()+1800000).toISOString()};
      if(sql.startsWith('INSERT INTO table_bookings')){
        assert.equal((sql.match(/\?/g)||[]).length,args.length);
        inserted=args;return {id:1};
      }
    }
  };}};
  const body={date:'2099-06-15',service:'LUNCH',tableId:1,name:'Guest',phone:'09171234567',arrivalTime:'12:00',key:randomUUID()};
  try {
    for(const [guests,deposit,method,expected] of [[2,50,'GCASH','SUBMITTED'],[4,0,'CARD','SUBMITTED'],[4,50,'GIFT_COUPON','AWAITING']]){
      percentage=deposit;
      const result=await bookings.book(db,{...body,guests,paymentMethod:method});
      assert.equal(result.paymentState,expected);
      assert.match(result.reference,/^TB-[A-F0-9]{8}$/);
      assert.equal(inserted[17],method);
      assert.equal(inserted[18],expected==='SUBMITTED'?0:null);
      assert.equal(result.expiresAt===null,expected==='SUBMITTED');
    }
    for(const paymentMethod of [undefined,'','CASH'])await assert.rejects(bookings.book(db,{...body,guests:2,paymentMethod}),{status:400});
  } finally {mock.restoreAll();}
});

test('Accounting approval is the step that confirms a no-deposit booking',async()=>{
  const payment=require('../src/booking-payment');
  let state='SUBMITTED',sms=0;
  const db={prepare(sql){return {
    async get(){return {id:1,status:'BOOKED',payment_state:state,down_payment:0,payment_amount:0,service_date:'2099-06-15',customer_name:'Guest',guests:2};},
    async all(){return [{name:'Table 1',capacity:4,seats:2}];},
    async run(...args){if(sql.startsWith('UPDATE table_bookings'))state=args[0];if(sql.startsWith('INSERT INTO booking_sms'))sms++;}
  };}};
  assert.equal((await payment.review(db,1,{action:'CONFIRM'},{id:'accountant-1'})).paymentState,'CONFIRMED');
  assert.equal(sms,1);
});
