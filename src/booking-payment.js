const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
function price(date,guests,percentage=50) {
  const day=new Date(date+'T00:00:00Z').getUTCDay();
  const pricePerGuest=[0,6].includes(day)?599:549;
  const total=pricePerGuest*guests;
  return {pricePerGuest,total,downPayment:guests>=4?Math.round(total*percentage)/100:0};
}
async function expire(db) {
  await db.prepare("UPDATE table_bookings SET status='CANCELLED',payment_state='EXPIRED',updated_at=CURRENT_TIMESTAMP WHERE status='BOOKED' AND payment_state='AWAITING' AND hold_expires_at<=CURRENT_TIMESTAMP").run();
}
async function guest(db,body) {
  await expire(db);
  if(typeof body?.key!=='string'||typeof body?.reference!=='string')fail('Booking access is required.',403);
  const booking=await db.prepare('SELECT * FROM table_bookings WHERE submission_key=? AND reference=? AND bundle_id IS NULL').get(body.key,body.reference);
  if(!booking)fail('Booking not found.',404);
  return booking;
}
async function status(db,body) {
  const b=await guest(db,body);
  const tables=await db.prepare('SELECT t.name,t.capacity,b.reserved_seats AS seats FROM table_bookings b JOIN dining_tables t ON t.id=b.table_id WHERE b.id=? OR b.bundle_id=? ORDER BY t.id').all(b.id,b.id);
  return {reference:b.reference,status:b.status,paymentState:b.payment_state,paymentMethod:b.payment_method,expiresAt:b.hold_expires_at,serverTime:new Date().toISOString(),date:b.service_date,service:b.service,arrivalTime:b.arrival_time,guests:b.guests,pricePerGuest:b.price_per_guest,total:b.booking_total,downPayment:b.down_payment,tables};
}
async function submit(db,body) {
  const b=await guest(db,body);
  const reference=typeof body.paymentReference==='string'?body.paymentReference.trim():'';
  const amount=Number(body.amount);
  const paymentMethod=body.paymentMethod ?? b.payment_method;
  if(!['GCASH','CARD','GIFT_COUPON'].includes(paymentMethod))fail('Choose GCash, Card, or Gift Coupon.');
  if(!reference||reference.length>120||/[\u0000-\u001f]/.test(reference)||!Number.isFinite(amount)||amount<=0||amount>100000000||Math.abs(amount*100-Math.round(amount*100))>0.00001)fail('Enter the payment reference and a valid peso amount.');
  if(b.payment_state==='SUBMITTED'&&b.payment_method===paymentMethod&&b.payment_reference===reference&&Number(b.payment_amount)===amount)return status(db,body);
  if(b.status!=='BOOKED'||b.payment_state!=='AWAITING')fail('This hold expired or payment has already been submitted.',409);
  if(b.down_payment===null)fail('The booking price needs review before payment can be submitted.',409);
  if(amount<Number(b.down_payment))fail(`The required down payment is ₱${Number(b.down_payment).toFixed(2)}.`);
  if(amount>Number(b.booking_total))fail('The payment cannot exceed the booking total.');
  if(await db.prepare('SELECT id FROM table_bookings WHERE bundle_id IS NULL AND LOWER(payment_reference)=LOWER(?) AND id<>?').get(reference,b.id))fail('This payment reference has already been submitted.',409);
  await db.prepare("UPDATE table_bookings SET payment_state='SUBMITTED',payment_method=?,payment_reference=?,payment_amount=?,payment_submitted_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE (id=? OR bundle_id=?) AND status='BOOKED' AND payment_state='AWAITING'").run(paymentMethod,reference,amount,b.id,b.id);
  return status(db,body);
}
async function inbox(db) {
  await expire(db);
  return {bookings:await db.prepare(`SELECT b.id,b.reference,b.customer_name,b.phone,b.service_date,b.service,b.arrival_time,b.guests,b.payment_state,b.payment_method,b.payment_reference,b.payment_amount,b.payment_submitted_at,b.booking_total,b.down_payment,
    COALESCE(s.status,'NOT_QUEUED') AS sms_status,s.last_error AS sms_error,s.segments_sent,jsonb_array_length(s.segments) AS segments_total,
    (SELECT json_agg(json_build_object('name',t.name,'capacity',t.capacity,'seats',m.reserved_seats) ORDER BY t.id) FROM table_bookings m JOIN dining_tables t ON t.id=m.table_id WHERE m.id=b.id OR m.bundle_id=b.id) AS tables
    FROM table_bookings b LEFT JOIN booking_sms s ON s.booking_id=b.id WHERE b.bundle_id IS NULL AND b.payment_state IN ('SUBMITTED','CONFIRMED','DECLINED') ORDER BY CASE WHEN b.payment_state='SUBMITTED' THEN 0 ELSE 1 END,b.payment_submitted_at DESC LIMIT 100`).all()};
}
function message(b,tables) {
  const date=new Intl.DateTimeFormat('en-PH',{dateStyle:'long',timeZone:'Asia/Manila'}).format(new Date(b.service_date+'T00:00:00+08:00'));
  const seats=tables.reduce((sum,t)=>sum+(t.seats??t.capacity),0);
  const arrival=b.arrival_time?` at ${new Intl.DateTimeFormat('en-PH',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Manila'}).format(new Date(b.service_date+'T'+b.arrival_time+':00+08:00'))}`:'';
  return `Thank you ${b.customer_name} for booking ${date}, ${b.service==='LUNCH'?'Lunch':'Dinner'}${arrival} at Tong Seafood Buffet. Your booking for ${b.guests} guests is confirmed${tables.length>1?' (bundle booking)':''}: ${tables.map(t=>`${t.name} (${t.seats??t.capacity} reserved seats of ${t.capacity})`).join('; ')}. Total: ${seats} seats. Reference: ${b.reference}.`;
}
async function review(db,id,body,user) {
  const b=await db.prepare('SELECT * FROM table_bookings WHERE id=? AND bundle_id IS NULL FOR UPDATE').get(id);
  if(!b)fail('Booking not found.',404);
  if(!['CONFIRM','DECLINE'].includes(body?.action))fail('Choose confirm or decline.');
  const target=body.action==='CONFIRM'?'CONFIRMED':'DECLINED';
  if(b.payment_state===target)return {reference:b.reference,paymentState:target,changed:false};
  if(b.status!=='BOOKED'||b.payment_state!=='SUBMITTED')fail('Only a submitted payment for an active reservation can be reviewed.',409);
  if(target==='CONFIRMED'&&(b.down_payment===null||Number(b.payment_amount)<Number(b.down_payment)))fail('The submitted amount does not cover the required down payment.',409);
  await db.prepare("UPDATE table_bookings SET payment_state=?,status=?,payment_reviewed_by=?,payment_reviewed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? OR bundle_id=?").run(target,target==='DECLINED'?'CANCELLED':'BOOKED',user.id,id,id);
  if(target==='CONFIRMED') {
    const tables=await db.prepare('SELECT t.name,t.capacity,b.reserved_seats AS seats FROM table_bookings b JOIN dining_tables t ON t.id=b.table_id WHERE b.id=? OR b.bundle_id=? ORDER BY t.id').all(id,id);
    await db.prepare('INSERT INTO booking_sms(booking_id,phone,message) VALUES (?,?,?) ON CONFLICT DO NOTHING').run(id,b.phone,message(b,tables));
  }
  return {reference:b.reference,paymentState:target,changed:true};
}
module.exports={expire,status,submit,inbox,review,message,price};
