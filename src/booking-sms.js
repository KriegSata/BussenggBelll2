function normalizePhone(phone) {
  let digits=String(phone).replace(/[\s()+.-]/g,'');
  if(/^09\d{9}$/.test(digits))digits='63'+digits.slice(1);
  else if(/^9\d{9}$/.test(digits))digits='63'+digits;
  if(!/^639\d{9}$/.test(digits))throw Object.assign(new Error('Enter a valid Philippine mobile number, such as 09xxxxxxxxx.'),{status:400});
  return '+'+digits;
}
function segmentMessage(message) {
  const chars=Array.from(message);
  if(chars.length<=160)return [message];
  const size=160-2*String(chars.length).length-4,parts=[];
  for(let i=0;i<chars.length;i+=size)parts.push(chars.slice(i,i+size).join(''));
  return parts.map((part,i)=>`[${i+1}/${parts.length}] ${part}`);
}
// Add a provider adapter here using its official API contract; never guess from an API key.
async function send({phone,message},env=process.env,request=fetch) {
  const provider=(env.BOOKING_SMS_PROVIDER||'').trim().toLowerCase();
  const key=env.BOOKING_SMS_API_KEY,sender=env.BOOKING_SMS_SENDER_ID;
  let url,body,headers={'accept':'application/json'},readId;
  if(!['semaphore','philsms','twilio','smsapiph'].includes(provider))return {configured:false};
  if(provider==='smsapiph') {
    if(!key)return {configured:false};
    if(Array.from(message).length>160)throw Object.assign(new Error('SMS API PH permits 160 characters per message.'),{rejected:true});
    url='https://smsapiph.onrender.com/api/v1/send/sms';
    headers['x-api-key']=key;headers['content-type']='application/json';
    body=JSON.stringify({recipient:normalizePhone(phone),message});
  } else if(provider==='twilio') {
    const account=env.BOOKING_SMS_ACCOUNT_SID,secret=env.BOOKING_SMS_API_SECRET||env.BOOKING_SMS_AUTH_TOKEN;
    if(!account||!secret||!sender||(!key&&!env.BOOKING_SMS_AUTH_TOKEN))return {configured:false};
    if(!/^AC[a-f0-9]{32}$/i.test(account))throw new Error('Invalid SMS account configuration.');
    url=`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`;
    headers.authorization='Basic '+Buffer.from(`${key||account}:${secret}`).toString('base64');
    body=new URLSearchParams({To:normalizePhone(phone),From:sender,Body:message});
    readId=data=>!data.error_code&&!['failed','undelivered','canceled'].includes(data.status)&&data.sid;
  } else {
    if(!key||(provider==='philsms'&&!sender))return {configured:false};
    const recipient=normalizePhone(phone).slice(1);
    if(provider==='semaphore') {
      url='https://api.semaphore.co/api/v4/messages';
      body=new URLSearchParams({apikey:key,number:recipient,message,...(sender?{sendername:sender}:{})});
      readId=data=>Array.isArray(data)&&data.length===1&&!['Failed','Refunded'].includes(data[0].status)&&data[0].message_id;
    } else {
      url='https://app.philsms.com/api/v3/sms/send';
      headers.authorization='Bearer '+key;headers['content-type']='application/json';
      body=JSON.stringify({recipient,sender_id:sender,type:/[^\x00-\x7f]/.test(message)?'unicode':'plain',message});
      readId=data=>data.status==='success'&&(data.data?.uid||data.data?.[0]?.uid);
    }
  }
  if(body instanceof URLSearchParams)headers['content-type']='application/x-www-form-urlencoded';
  let response;
  try {response=await request(url,{method:'POST',headers,body,signal:AbortSignal.timeout(12000),redirect:'error'});}
  catch {throw new Error('Could not reach the SMS provider or the request timed out. Check provider history before retrying.');}
  if(!response.ok) {
    const errors={400:'Check the recipient and message format.',401:'Check the SMS API key.',403:'Check the SMS account permissions.',413:'The message is too long.',422:'The provider rejected the recipient.',429:'SMS rate limit reached. Wait before retrying.'};
    throw Object.assign(new Error(`SMS provider returned HTTP ${response.status}. ${errors[response.status]||'Check the provider before retrying.'}`),{rejected:!!errors[response.status]});
  }
  let data;
  try {data=await response.json();}
  catch {throw new Error('SMS provider returned an unreadable response. Check provider history before retrying.');}
  if(provider==='smsapiph') {
    // The provider frontend checks success; its quickstart does not document a message ID.
    if(data?.success!==true||data.error)throw new Error('SMS provider did not acknowledge delivery submission.');
    return {configured:true,accepted:true};
  }
  const providerId=readId(data);
  if(!providerId)throw new Error('SMS provider did not acknowledge delivery submission.');
  return {configured:true,providerId:String(providerId)};
}
async function dispatch(db,id) {
  const row=await db.prepare("UPDATE booking_sms SET status='SENDING',last_error=NULL WHERE booking_id=? AND status IN ('PENDING','NOT_CONFIGURED','FAILED') RETURNING *").get(id);
  if(!row)return;
  try {
    const provider=(process.env.BOOKING_SMS_PROVIDER||'').trim().toLowerCase();
    const sent=row.segments_sent||0;
    if(sent&&row.sms_provider!==provider)throw new Error('SMS provider changed after partial acceptance. Check the provider before retrying.');
    const segments=sent?row.segments:provider==='smsapiph'?segmentMessage(row.message):[row.message];
    await db.prepare('UPDATE booking_sms SET segments=?::jsonb,sms_provider=? WHERE booking_id=?').run(JSON.stringify(segments),provider,id);
    for(let index=sent;index<segments.length;index++) {
      const result=await module.exports.send({phone:row.phone,message:segments[index],idempotencyKey:`booking-${id}-${index+1}`});
      if(!result.configured) {await db.prepare("UPDATE booking_sms SET status='NOT_CONFIGURED' WHERE booking_id=?").run(id);return;}
      if(!result.providerId&&!result.accepted)throw new Error('Provider did not acknowledge the SMS.');
      await db.prepare('UPDATE booking_sms SET segments_sent=?,provider_id=? WHERE booking_id=?').run(index+1,result.providerId||null,id);
    }
    await db.prepare("UPDATE booking_sms SET status='SENT',sent_at=CURRENT_TIMESTAMP WHERE booking_id=?").run(id);
  } catch(error) {
    // Only explicit rejections are safe to retry; uncertain sends require acknowledgment.
    await db.prepare('UPDATE booking_sms SET status=?,last_error=? WHERE booking_id=?').run(error.rejected?'FAILED':'UNKNOWN',error.message,id);
  }
}
async function retry(db,id,body) {
  const row=await db.prepare('SELECT s.status,b.payment_state,b.status AS booking_status FROM booking_sms s JOIN table_bookings b ON b.id=s.booking_id WHERE s.booking_id=? FOR UPDATE OF s').get(id);
  const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status});};
  if(!row)fail('Booking SMS not found.',404);
  if(row.payment_state!=='CONFIRMED'||!['BOOKED','SEATED'].includes(row.booking_status))fail('Only an active confirmed booking can send a confirmation SMS.');
  if(row.status==='UNKNOWN') {
    if(body?.retryUncertain!==true)fail('Previous delivery is uncertain. Acknowledge the duplicate-message risk before retrying.');
    await db.prepare("UPDATE booking_sms SET status='FAILED' WHERE booking_id=?").run(id);
  } else if(!['PENDING','NOT_CONFIGURED','FAILED'].includes(row.status))fail('This SMS was already accepted or is currently sending.');
  return {queued:true};
}
module.exports={send,dispatch,normalizePhone,segmentMessage,retry};
