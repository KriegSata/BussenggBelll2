function normalizePhone(phone) {
  let digits=String(phone).replace(/[\s()+.-]/g,'');
  if(/^09\d{9}$/.test(digits))digits='63'+digits.slice(1);
  else if(/^9\d{9}$/.test(digits))digits='63'+digits;
  if(!/^639\d{9}$/.test(digits))throw Object.assign(new Error('Enter a valid Philippine mobile number, such as 09xxxxxxxxx.'),{status:400});
  return '+'+digits;
}
// Add a provider adapter here using its official API contract; never guess from an API key.
async function send({phone,message},env=process.env,request=fetch) {
  const provider=(env.BOOKING_SMS_PROVIDER||'').trim().toLowerCase();
  const key=env.BOOKING_SMS_API_KEY,sender=env.BOOKING_SMS_SENDER_ID;
  let url,body,headers={'accept':'application/json'},readId;
  if(!['semaphore','philsms','twilio'].includes(provider))return {configured:false};
  if(provider==='twilio') {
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
  const response=await request(url,{method:'POST',headers,body,signal:AbortSignal.timeout(12000),redirect:'error'});
  if(!response.ok)throw new Error('SMS provider did not accept the request.');
  const providerId=readId(await response.json());
  if(!providerId)throw new Error('SMS provider did not acknowledge delivery submission.');
  return {configured:true,providerId:String(providerId)};
}
async function dispatch(db,id) {
  const row=await db.prepare("UPDATE booking_sms SET status='SENDING' WHERE booking_id=? AND status IN ('PENDING','NOT_CONFIGURED') RETURNING *").get(id);
  if(!row)return;
  try {
    const result=await module.exports.send({phone:row.phone,message:row.message,idempotencyKey:'booking-'+id});
    if(!result.configured) {await db.prepare("UPDATE booking_sms SET status='NOT_CONFIGURED' WHERE booking_id=?").run(id);return;}
    if(!result.providerId)throw new Error('Provider did not acknowledge the SMS.');
    await db.prepare("UPDATE booking_sms SET status='SENT',provider_id=?,sent_at=CURRENT_TIMESTAMP WHERE booking_id=?").run(result.providerId,id);
  } catch {
    // An uncertain delivery must be reconciled before retrying, to avoid duplicate SMS.
    await db.prepare("UPDATE booking_sms SET status='UNKNOWN' WHERE booking_id=?").run(id);
  }
}
module.exports={send,dispatch,normalizePhone};
