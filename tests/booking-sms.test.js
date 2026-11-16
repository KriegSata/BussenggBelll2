const test=require('node:test'),assert=require('node:assert/strict');
const {send,normalizePhone}=require('../src/booking-sms');
const {price}=require('../src/booking-payment');
test('weekday/weekend pricing uses booking date and 50 percent of actual guests',()=>{
  assert.deepEqual(price('2026-11-20',4),{pricePerGuest:549,total:2196,downPayment:1098});
  assert.deepEqual(price('2026-11-21',5),{pricePerGuest:599,total:2995,downPayment:1497.5});
  assert.equal(price('2026-11-22',50).downPayment,14975);
  assert.equal(price('2026-11-23',3).downPayment,0);
});
test('Philippine mobile numbers normalize without permitting multiple recipients',()=>{
  for(const n of ['09171234567','+639171234567','9171234567'])assert.equal(normalizePhone(n),'+639171234567');
  for(const n of ['1234567','09171234567,09171234568','+15551234567'])assert.throws(()=>normalizePhone(n));
});
test('SMS remains unconfigured without the selected provider credentials',async()=>{
  const request=()=>assert.fail('Network must not be used');
  for(const provider of ['', 'unknown','semaphore','philsms','twilio'])assert.deepEqual(await send({phone:'09171234567',message:'Hello'},{BOOKING_SMS_PROVIDER:provider},request),{configured:false});
});
test('supported providers get their documented payload and authentication without real sends',async()=>{
  for(const provider of ['semaphore','philsms','twilio']) {
    let captured;
    const env={BOOKING_SMS_PROVIDER:provider,BOOKING_SMS_API_KEY:'test-key',BOOKING_SMS_SENDER_ID:'TONG',BOOKING_SMS_API_SECRET:'test-secret',BOOKING_SMS_ACCOUNT_SID:'AC'+'0'.repeat(32)};
    const request=async(url,options)=>{captured={url,...options};return {ok:true,json:async()=>provider==='semaphore'?[{message_id:123,status:'Queued'}]:provider==='philsms'?{status:'success',data:{uid:'sms-123'}}:{sid:'SM123',status:'queued'}};};
    assert.equal((await send({phone:'09171234567',message:'Booking confirmed'},env,request)).configured,true);
    assert.equal(captured.method,'POST');assert.equal(captured.redirect,'error');
    if(provider==='philsms'){assert.equal(captured.headers.authorization,'Bearer test-key');assert.equal(JSON.parse(captured.body).recipient,'639171234567');}
    else {assert.equal(captured.body.get(provider==='twilio'?'To':'number'),provider==='twilio'?'+639171234567':'639171234567');}
    assert.ok(!captured.url.includes('test-key'));
  }
});
test('failed or malformed provider responses are not reported as sent',async()=>{
  const env={BOOKING_SMS_PROVIDER:'semaphore',BOOKING_SMS_API_KEY:'test'};
  for(const result of [{ok:false},{ok:true,json:async()=>[{message_id:12,status:'Failed'}]},{ok:true,json:async()=>({})}])await assert.rejects(()=>send({phone:'09171234567',message:'Hello'},env,async()=>result));
});
