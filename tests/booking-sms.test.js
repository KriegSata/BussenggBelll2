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
  for(const provider of ['', 'unknown','semaphore','philsms','twilio','smsapiph'])assert.deepEqual(await send({phone:'09171234567',message:'Hello'},{BOOKING_SMS_PROVIDER:provider},request),{configured:false});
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

test('SMS API PH uses the supplied endpoint, key header and Philippine recipient format',async()=>{
  const env={BOOKING_SMS_PROVIDER:'smsapiph',BOOKING_SMS_API_KEY:'test-private-key'};
  const result=await send({phone:'09171234567',message:'Your booking is confirmed'},env,async(url,options)=>{
    assert.equal(url,'https://smsapiph.onrender.com/api/v1/send/sms');
    assert.equal(options.method,'POST');assert.equal(options.redirect,'error');
    assert.equal(options.headers['x-api-key'],'test-private-key');
    assert.equal(options.headers['content-type'],'application/json');
    assert.equal(options.headers.authorization,undefined);
    assert.deepEqual(JSON.parse(options.body),{recipient:'+639171234567',message:'Your booking is confirmed'});
    assert.ok(!url.includes('test-private-key'));
    return {ok:true,json:async()=>({success:true})};
  });
  assert.deepEqual(result,{configured:true,accepted:true});
});

test('SMS API PH requires an explicit success response, including for HTTP 200',async()=>{
  const env={BOOKING_SMS_PROVIDER:'smsapiph',BOOKING_SMS_API_KEY:'test'};
  for(const data of [{success:false,error:'Rejected'},{success:true,error:'Rejected'},{},{status:'queued'},null]) {
    await assert.rejects(()=>send({phone:'09171234567',message:'Hello'},env,async()=>({ok:true,json:async()=>data})));
  }
  await assert.rejects(()=>send({phone:'09171234567',message:'Hello'},env,async()=>({ok:false})));
  await assert.rejects(()=>send({phone:'09171234567',message:'Hello'},env,async()=>{throw Error('Timeout');}));
});

function queue(message) {
  const row={status:'PENDING',phone:'09171234567',message,segments_sent:0};
  const db={prepare(sql){return {
    async get(){
      if(sql.startsWith('SELECT'))return {status:row.status,payment_state:'CONFIRMED',booking_status:'BOOKED'};
      if(!['PENDING','NOT_CONFIGURED','FAILED'].includes(row.status))return;
      row.status='SENDING';row.last_error=null;return {...row};
    },
    async run(...args){
      if(sql.includes('SET segments=')){row.segments=JSON.parse(args[0]);row.sms_provider=args[1];}
      else if(sql.includes('SET segments_sent=')){row.segments_sent=args[0];row.provider_id=args[1];}
      else if(sql.includes("SET status='SENT'"))row.status='SENT';
      else if(sql.includes("SET status='FAILED'"))row.status='FAILED';
      else if(sql.includes("SET status='NOT_CONFIGURED'"))row.status='NOT_CONFIGURED';
      else if(sql.includes('SET status=?')){row.status=args[0];row.last_error=args[1];}
      else assert.fail('Unrecognized queue update');
    }
  };}};
  return {row,db};
}

function selectSmsApiPh(t) {
  const previous=process.env.BOOKING_SMS_PROVIDER;
  process.env.BOOKING_SMS_PROVIDER='smsapiph';
  t.after(()=>{if(previous===undefined)delete process.env.BOOKING_SMS_PROVIDER;else process.env.BOOKING_SMS_PROVIDER=previous;});
}

test('long and Unicode messages split into numbered messages within the documented limit',()=>{
  const {segmentMessage}=require('../src/booking-sms');
  assert.deepEqual(segmentMessage('a'.repeat(160)),['a'.repeat(160)]);
  for(const message of ['a'.repeat(161),'Booking '.repeat(250),'🦐'.repeat(200)]) {
    const parts=segmentMessage(message);
    assert.ok(parts.length>1);assert.ok(parts.every(p=>Array.from(p).length<=160));
    assert.equal(parts.map(p=>p.replace(/^\[\d+\/\d+\] /,'')).join(''),message);
  }
});

test('provider acceptance without a message ID completes the queue once',async t=>{
  selectSmsApiPh(t);const sms=require('../src/booking-sms'),{row,db}=queue('Hello');let calls=0;
  t.mock.method(sms,'send',async()=>{calls++;return {configured:true,accepted:true};});
  await sms.dispatch(db,1);await sms.dispatch(db,1);
  assert.equal(calls,1);assert.equal(row.status,'SENT');assert.equal(row.provider_id,null);assert.equal(row.segments_sent,1);
});

test('retry after a rejected segment resumes without resending accepted parts',async t=>{
  selectSmsApiPh(t);const sms=require('../src/booking-sms'),{row,db}=queue('Booking '.repeat(33)),sent=[];
  t.mock.method(sms,'send',async({message})=>{
    sent.push(message);
    if(sent.length===2)throw Object.assign(new Error('SMS rate limit reached.'),{rejected:true});
    return {configured:true,accepted:true};
  });
  await sms.dispatch(db,1);
  assert.equal(row.status,'FAILED');assert.equal(row.segments_sent,1);assert.match(row.last_error,/rate limit/);
  await sms.retry(db,1,{});await sms.dispatch(db,1);
  assert.equal(row.status,'SENT');assert.equal(row.segments_sent,2);assert.equal(sent.length,3);
  assert.equal(sent[1],sent[2]);assert.notEqual(sent[0],sent[2]);
  assert.ok(sent.every(message=>message.length<=160));
  await assert.rejects(()=>sms.retry(db,1,{}),{status:409});
});

test('uncertain delivery requires explicit duplicate-risk acknowledgment before retry',async t=>{
  selectSmsApiPh(t);const sms=require('../src/booking-sms'),{row,db}=queue('Hello');let calls=0;
  t.mock.method(sms,'send',async()=>{calls++;throw Error('Request timed out.');});
  await sms.dispatch(db,1);await sms.dispatch(db,1);
  assert.equal(row.status,'UNKNOWN');assert.equal(calls,1);
  await assert.rejects(()=>sms.retry(db,1,{}),{status:409});
  await sms.retry(db,1,{retryUncertain:true});assert.equal(row.status,'FAILED');
});

test('client rejections are actionable and raw provider bodies do not leak through errors',async()=>{
  const env={BOOKING_SMS_PROVIDER:'smsapiph',BOOKING_SMS_API_KEY:'test-key'};
  for(const status of [400,401,403,413,422,429])await assert.rejects(()=>send({phone:'09171234567',message:'Hello'},env,async()=>({ok:false,status})),error=>error.rejected&&error.message.includes(String(status)));
  await assert.rejects(()=>send({phone:'09171234567',message:'a'.repeat(161)},env,()=>assert.fail('Oversize message must not be sent')),error=>error.rejected);
  await assert.rejects(()=>send({phone:'09171234567',message:'Hello'},env,async()=>({ok:true,json:async()=>{throw Error('sensitive-provider-body');}})),error=>!error.message.includes('sensitive-provider-body')&&error.message.includes('unreadable'));
});
