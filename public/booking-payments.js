function createGuestBookingPayment({root,request,staff,active}) {
  const launcher=document.createElement('section');launcher.className='card booking-payment-card';launcher.hidden=true;
  launcher.innerHTML='<button type="button" class="primary">Open booking payment</button>';
  const node=document.createElement('dialog');node.className='booking-dialog booking-payment-dialog';node.setAttribute('aria-label','Booking payment');
  node.innerHTML=`<div class="approval-dialog-heading"><h2>Booking payment</h2><button type="button" class="secondary booking-payment-close" data-payment-close aria-label="Close payment">✕</button></div>
    <label class="booking-payment-reference">Booking reference<select data-payment-booking></select></label>
    <section class="booking-payment-summary" aria-label="Booking cost"><div class="booking-payment-summary-top"><span>50% down payment</span><span data-hold-countdown class="booking-payment-timer" role="timer" aria-label="Time remaining to submit payment"></span></div><strong data-hold-price class="booking-payment-deposit"></strong><p data-hold-breakdown></p><div class="booking-payment-reservation"><p data-hold-visit></p><p data-hold-tables></p></div></section>
    <p data-hold-message class="booking-payment-status" role="status" aria-live="polite"></p>
    <form><div class="form-grid"><label>Payment reference<input name="paymentReference" required maxlength="120" autocomplete="off" placeholder="Enter transaction reference"></label><label>Amount paid (₱)<input name="amount" type="number" required min="0.01" step="0.01" inputmode="decimal" placeholder="0.00"></label></div><p class="booking-payment-instructions">Pay through the restaurant’s payment instructions, then submit your reference for verification.</p><button class="primary booking-payment-submit" type="submit">Submit payment for review</button></form>
    <p data-hold-error class="form-error hidden" role="alert"></p><div class="booking-payment-footer"><button type="button" class="secondary" data-hold-refresh>Refresh status</button></div>`;

  root.append(launcher,node);
  const $=selector=>node.querySelector(selector),select=$('select'),form=$('form');
  let records=[],access,booking,offset=0,busy=false,version=0;
  function open(){if(active()&&!node.open)node.showModal();}
  launcher.querySelector('button').onclick=()=>{open();load();};
  $('[data-payment-close]').onclick=()=>node.close();
  if(!staff)try{records=JSON.parse(localStorage.getItem('tong:booking-holds')||'[]').filter(r=>typeof r.key==='string'&&typeof r.reference==='string');}catch{}
  function options(){select.replaceChildren(...records.map(r=>{const option=document.createElement('option');option.value=r.reference;option.textContent=r.reference;return option;}));if(access)select.value=access.reference;}
  function error(message){$('[data-hold-error]').textContent=message;$('[data-hold-error]').classList.toggle('hidden',!message);}
  function countdown(){
    if(!booking||booking.paymentState!=='AWAITING'||booking.status!=='BOOKED'){$('[data-hold-countdown]').textContent='';return;}
    const left=Math.max(0,Math.ceil((Date.parse(booking.expiresAt)-Date.now()-offset)/1000));
    $('[data-hold-countdown]').textContent=left?`${Math.floor(left/60)}:${String(left%60).padStart(2,'0')} left`:'Hold expired';
    $('[data-hold-countdown]').classList.toggle('is-urgent',left<=300);
    form.querySelector('button').disabled=busy||!left;
    form.querySelector('button').textContent=busy?'Submitting…':'Submit payment for review';
  }
  function render(){
    const labels={AWAITING:'Awaiting down payment. Submit within 30 minutes to keep these seats.',SUBMITTED:'Payment submitted. Your seats remain reserved while Accounting verifies payment.',CONFIRMED:'Payment confirmed. Your booking is confirmed.',EXPIRED:'The 30-minute payment hold expired. These seats have been released.',DECLINED:'Accounting declined the payment. These seats have been released.',NONE:'Booking confirmed.'};
    $('[data-hold-message]').textContent=booking.status==='CANCELLED'&&!['EXPIRED','DECLINED'].includes(booking.paymentState)?'Booking cancelled.':labels[booking.paymentState];
    const money=value=>'₱'+Number(value||0).toLocaleString(undefined,{minimumFractionDigits:2});
    $('[data-hold-price]').textContent=booking.downPayment===null?'Price needs review':money(booking.downPayment);
    $('[data-hold-breakdown]').textContent=`${booking.guests} guests × ${money(booking.pricePerGuest)} · Total ${money(booking.total)}`;
    $('[data-hold-visit]').textContent=booking.date?`${new Intl.DateTimeFormat('en-PH',{dateStyle:'medium',timeZone:'Asia/Manila'}).format(new Date(booking.date+'T00:00:00+08:00'))} · ${booking.service==='LUNCH'?'Lunch':'Dinner'}${booking.arrivalTime?' · Arrival '+booking.arrivalTime:''}`:'';
    $('[data-hold-tables]').textContent=(booking.tables||[]).map(t=>`${t.name} · ${t.seats??t.capacity} reserved seats of ${t.capacity}`).join(' / ');
    $('[data-hold-message]').setAttribute('data-payment-state',booking.paymentState);
    form.elements.amount.min=booking.downPayment||0.01;form.elements.amount.max=booking.total||100000000;
    form.hidden=booking.paymentState!=='AWAITING'||booking.status!=='BOOKED';countdown();
  }
  async function load(){
    if(!access||!active())return;const current=version,credentials={...access};
    try{const result=await request('/api/public/booking-payment/status',{method:'POST',body:JSON.stringify(credentials)});if(current!==version)return;booking=result;offset=Date.parse(result.serverTime)-Date.now();render();}
    catch(err){if(current===version){error(err.message);form.hidden=true;}}
  }
  select.onchange=()=>{version++;access=records.find(r=>r.reference===select.value);booking=null;form.reset();error('');load();};
  $('[data-hold-refresh]').onclick=load;
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy||!access)return;busy=true;countdown();error('');const current=version;
    try{const result=await request('/api/public/booking-payment/submit',{method:'POST',body:JSON.stringify({...access,paymentReference:form.elements.paymentReference.value,amount:Number(form.elements.amount.value)})});if(current!==version)return;booking=result;render();}
    catch(err){if(current===version){error(err.message);await load();}}
    finally{busy=false;form.querySelector('button').textContent='Submit payment for review';countdown();}
  });
  setInterval(()=>{if(active()&&!document.hidden){countdown();}},1000);
  setInterval(()=>{if(active()&&!document.hidden&&!busy)load();},10000);
  return {async show(record){version++;access=record;booking=null;form.reset();error('');if(!records.some(r=>r.reference===record.reference))records.push(record);options();launcher.hidden=false;form.hidden=true;$('[data-hold-message]').textContent='Loading booking payment…';$('[data-hold-countdown]').textContent='';$('[data-hold-price]').textContent='—';$('[data-hold-breakdown]').textContent='';$('[data-hold-visit]').textContent='';$('[data-hold-tables]').textContent='';$('[data-hold-message]').setAttribute('data-payment-state','');open();if(!staff)try{localStorage.setItem('tong:booking-holds',JSON.stringify(records));}catch{}await load();},resume(){if(records.length)this.show(records.at(-1));},reset(){version++;access=null;booking=null;node.close();launcher.hidden=true;form.reset();if(staff){records=[];options();}}};
}

function createBookingPaymentReview({root,api,state,escapeHTML:escape,feedback,confirmAction}) {
  root.innerHTML='<div class="section-heading"><h3>Booking down payments</h3><button type="button" class="secondary" data-review-refresh>Refresh bookings</button></div><p data-review-status role="status"></p><div class="table-surface"><table><thead><tr><th>Guest &amp; booking</th><th>Payment reference</th><th>Amount</th><th>Status / SMS</th><th>Actions</th></tr></thead><tbody></tbody></table></div>';
  let version=0,busy=false;
  async function load(){
    const current=++version,user=state.user?.id;root.hidden=state.user?.role!=='ACCOUNTANT';if(root.hidden)return;
    try{const result=await api('/api/booking-payments');if(current!==version||user!==state.user?.id)return;
      root.querySelector('tbody').innerHTML=result.bookings.map(b=>`<tr><td><strong>${escape(b.customer_name)}</strong><br>${escape(b.service_date)} · ${escape(b.service)}${b.arrival_time?' · Arrival '+escape(b.arrival_time):''} · ${b.guests} guests<br>${escape(b.phone)}<br>${escape(b.reference)}<br>${b.tables.map(t=>escape(t.name)+' ('+(t.seats??t.capacity)+' reserved seats of '+t.capacity+')').join(', ')}</td><td>${escape(b.payment_reference)}</td><td>₱${Number(b.payment_amount).toLocaleString(undefined,{minimumFractionDigits:2})}<br>Required: ₱${Number(b.down_payment).toLocaleString(undefined,{minimumFractionDigits:2})}<br>Total: ₱${Number(b.booking_total).toLocaleString(undefined,{minimumFractionDigits:2})}</td><td>${escape({SUBMITTED:'Awaiting review',CONFIRMED:'Confirmed',DECLINED:'Declined'}[b.payment_state])}${b.payment_state==='CONFIRMED'?'<br>SMS: '+escape({NOT_CONFIGURED:'Provider not connected',PENDING:'Queued',SENDING:'Sending',SENT:'Accepted by provider',FAILED:'Rejected — retry available',UNKNOWN:'Delivery uncertain — check provider'}[b.sms_status]||b.sms_status)+(b.segments_total>1?'<br>'+Number(b.segments_sent||0)+' / '+Number(b.segments_total)+' messages accepted':'')+(b.sms_error?'<br>'+escape(b.sms_error):''):''}</td><td>${b.payment_state==='SUBMITTED'?`<button type="button" class="primary" data-payment-review="CONFIRM" data-id="${b.id}">Confirm payment</button> <button type="button" class="secondary" data-payment-review="DECLINE" data-id="${b.id}">Decline</button>`:b.payment_state==='CONFIRMED'&&['PENDING','NOT_CONFIGURED','FAILED','UNKNOWN'].includes(b.sms_status)?`<button type="button" class="secondary" data-payment-review="SMS" data-sms-uncertain="${b.sms_status==='UNKNOWN'}" data-id="${b.id}">Retry SMS</button>`:''}</td></tr>`).join('')||'<tr><td colspan="5">No booking payments</td></tr>';
      root.querySelector('[data-review-status]').textContent='';
    }catch(err){if(current===version)root.querySelector('[data-review-status]').textContent=err.message;}
  }
  root.querySelector('[data-review-refresh]').onclick=load;
  root.addEventListener('click',async event=>{
    const button=event.target.closest('[data-payment-review]');if(!button||busy)return;
    const action=button.dataset.paymentReview,user=state.user?.id;
    const retryUncertain=action==='SMS'&&button.dataset.smsUncertain==='true';
    if(retryUncertain&&!await confirmAction('The previous delivery could not be verified. Check the provider message history first. Retrying may send a duplicate message. Retry anyway?','Retry SMS'))return;
    if(action!=='SMS'&&!await confirmAction(action==='CONFIRM'?'Confirm you verified this payment in the payment account. Confirming reserves the booking and queues its SMS.':'Decline this payment and release all reserved seats?',action==='CONFIRM'?'Confirm payment':'Decline payment'))return;
    if(state.user?.id!==user)return;busy=true;button.disabled=true;
    try{await api('/api/booking-payments/'+button.dataset.id+(action==='SMS'?'/sms':''),{method:'POST',body:JSON.stringify({action,...(retryUncertain?{retryUncertain:true}:{})})});if(state.user?.id===user){feedback(action==='SMS'?'SMS retry requested.':'Booking payment updated.');await load();}}
    catch(err){if(state.user?.id===user)feedback(err.message,true);}finally{busy=false;button.disabled=false;}
  });
  setInterval(()=>{if(state.task==='bookingPayments'&&state.user?.role==='ACCOUNTANT'&&!document.hidden&&!busy)load();},15000);
  return {load,reset(){version++;root.hidden=true;root.querySelector('tbody').innerHTML='';}};
}
