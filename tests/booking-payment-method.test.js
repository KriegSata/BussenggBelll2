const {test}=require('node:test');
const assert=require('node:assert/strict');
const payment=require('../src/booking-payment');

function fixture(method=null) {
  const booking={id:1,status:'BOOKED',payment_state:'AWAITING',payment_method:method,down_payment:100,booking_total:200};
  const db={prepare(sql){return {
    async get(){return sql.includes('submission_key')?booking:undefined;},
    async all(){return [];},
    async run(...args){if(sql.includes("payment_state='SUBMITTED'"))Object.assign(booking,{payment_state:'SUBMITTED',payment_method:args[0],payment_reference:args[1],payment_amount:args[2]});}
  };}};
  return {db,booking};
}

for(const method of ['GCASH','CARD','GIFT_COUPON'])test(`${method} persists on submission and retries cannot change it`,async()=>{
  const {db,booking}=fixture();
  const body={key:'key',reference:'booking',paymentReference:'receipt',amount:100,paymentMethod:method};
  assert.equal((await payment.submit(db,body)).paymentMethod,method);
  assert.equal((await payment.submit(db,body)).paymentMethod,method);
  await assert.rejects(payment.submit(db,{...body,paymentMethod:method==='CARD'?'GCASH':'CARD'}),{status:409});
  assert.equal(booking.payment_method,method);
});

test('unsupported and missing methods cannot submit an older hold',async()=>{
  for(const method of [undefined,'CASH','card','']) {
    const {db,booking}=fixture();
    await assert.rejects(payment.submit(db,{key:'key',reference:'booking',paymentReference:'receipt',amount:100,paymentMethod:method}),{status:400});
    assert.equal(booking.payment_state,'AWAITING');
  }
});

test('submission can use the method already saved with the booking',async()=>{
  const {db}=fixture('CARD');
  assert.equal((await payment.submit(db,{key:'key',reference:'booking',paymentReference:'receipt',amount:100})).paymentMethod,'CARD');
});
