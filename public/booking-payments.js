function createGuestBookingPayment({root,request,staff,active,onBookAnother,onStatus,onForget}) {
  const launcher=document.createElement('section');launcher.className='card booking-payment-card';launcher.hidden=true;
  launcher.innerHTML='<div class="section-heading"><h3>My bookings</h3><button type="button" class="secondary">View saved bookings</button></div><p>Bookings saved on this browser.</p><div data-saved-bookings class="booking-saved-list"></div>';
  const node=document.createElement('dialog');node.className='booking-dialog booking-payment-dialog';node.setAttribute('aria-label','Booking payment');
  node.innerHTML=`<div class="approval-dialog-heading"><h2 data-payment-title>Booking payment</h2><button type="button" class="secondary booking-payment-close" data-payment-close aria-label="Close payment">✕</button></div>
    <label class="booking-payment-reference">Booking reference<select data-payment-booking></select></label>
    <section class="booking-payment-summary" aria-label="Booking cost" hidden><div class="booking-payment-summary-top"><span data-hold-label>50% down payment</span><span data-hold-countdown class="booking-payment-timer" role="timer" aria-label="Time remaining to submit payment"></span></div><strong data-hold-price class="booking-payment-deposit"></strong><p data-hold-breakdown></p><div class="booking-payment-reservation"><p data-hold-visit></p><p data-hold-tables></p><p data-hold-method></p></div></section>
    <p data-hold-message class="booking-payment-status" role="status" aria-live="polite"></p>
    <section data-hold-unavailable class="booking-payment-unavailable" hidden><h3>Booking unavailable</h3><p>This saved booking could not be found. Choose another saved booking, or contact the restaurant with this reference to check your reservation.</p><button type="button" class="secondary" data-hold-another>Book another visit</button></section>
    <form><label class="booking-payment-method">How did you pay?<select name="paymentMethod" required><option value="">Choose payment method</option><option value="GCASH">GCash</option><option value="CARD">Card</option><option value="GIFT_COUPON">Gift Coupon</option></select></label><div class="form-grid"><label>Payment reference<input name="paymentReference" required maxlength="120" autocomplete="off" placeholder="Enter transaction reference"></label><label>Amount paid (₱)<input name="amount" type="number" required min="0.01" step="0.01" inputmode="decimal" placeholder="0.00"></label></div><p class="booking-payment-instructions">Pay through the restaurant’s payment instructions, then submit your reference for verification.</p><button class="primary booking-payment-submit" type="submit">Submit payment for review</button></form>
    <p data-hold-error class="form-error hidden" role="alert"></p><div class="booking-payment-footer"><button type="button" class="secondary" data-hold-remove>Remove from this browser</button><button type="button" class="secondary" data-hold-refresh>Refresh status</button><button type="button" class="primary" data-hold-done hidden>Done</button></div>`;

  root.append(launcher,node);
  const $=selector=>node.querySelector(selector),select=$('select'),form=$('form');
  let records=[],access,booking,offset=0,busy=false,version=0,loadVersion=0,missing=false;
  function open(){if(active()&&!node.open)node.showModal();}
  launcher.querySelector('button').onclick=()=>{open();load();};
  $('[data-payment-close]').onclick=()=>node.close();
  $('[data-hold-done]').onclick=()=>node.close();
  $('[data-hold-remove]').hidden=staff;
  $('[data-hold-remove]').onclick=async()=>{
    if(staff||busy||!access)return;
    if(!window.confirm(`Remove ${access.reference} from this browser? This does not cancel the restaurant reservation. Keep a copy of the reference if you need it.`))return;
    const remaining=records.filter(record=>record.reference!==access.reference);
    try{localStorage.setItem('tong:booking-holds',JSON.stringify(remaining));}
    catch{error('Could not remove the saved booking. Browser storage is unavailable.');return;}
    const removed=access.reference;version++;loadVersion++;records=remaining;access=null;clearDetails();options();onForget?.(removed);
    if(records.length)await show(records.at(-1));
    else{launcher.hidden=true;node.close();}
  };
  $('[data-hold-another]').hidden=staff||!onBookAnother;
  $('[data-hold-another]').onclick=()=>{node.close();onBookAnother?.();};
  if(!staff)try{records=JSON.parse(localStorage.getItem('tong:booking-holds')||'[]').filter(r=>r&&typeof r.key==='string'&&typeof r.reference==='string');}catch{}
  function options(){select.replaceChildren(...records.map(r=>{const option=document.createElement('option');option.value=r.reference;option.textContent=r.reference;return option;}));if(access)select.value=access.reference;
    launcher.querySelector('[data-saved-bookings]').replaceChildren(...records.slice().reverse().map(r=>{const button=document.createElement('button');button.type='button';button.className='secondary booking-saved-item';button.textContent=r.label?`${r.label} · ${r.reference.slice(0,11)}`:r.reference;button.title=r.reference;button.onclick=()=>show(r);return button;}));
    launcher.querySelector('button').textContent=`View saved bookings (${records.length})`;
  }
  function remember(record){const index=records.findIndex(r=>r.reference===record.reference);if(index<0)records.push(record);else records[index]={...records[index],...record};options();launcher.hidden=false;if(!staff)try{localStorage.setItem('tong:booking-holds',JSON.stringify(records));}catch{}}
  function clearDetails(){booking=null;$('[data-hold-done]').hidden=true;$('[data-payment-title]').textContent='Booking details';missing=false;form.reset();form.hidden=true;$('.booking-payment-summary').hidden=true;$('[data-hold-unavailable]').hidden=true;$('[data-hold-message]').hidden=false;error('');$('[data-hold-message]').textContent='Loading booking…';for(const selector of ['[data-hold-countdown]','[data-hold-breakdown]','[data-hold-visit]','[data-hold-tables]','[data-hold-method]'])$(selector).textContent='';$('[data-hold-price]').textContent='—';$('[data-hold-message]').setAttribute('data-payment-state','');}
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
    $('[data-payment-title]').textContent=booking.paymentState==='AWAITING'?'Booking payment':'Booking details';
    $('[data-hold-done]').hidden=booking.paymentState==='AWAITING';
    missing=false;$('.booking-payment-summary').hidden=false;$('[data-hold-unavailable]').hidden=true;$('[data-hold-message]').hidden=false;
    const percentage=Number(booking.total)>0?Math.round(Number(booking.downPayment)/Number(booking.total)*100):0;
    $('[data-hold-label]').textContent=Number(booking.downPayment)===0?'Booking summary':`${percentage}% down payment`;
    const labels={AWAITING:'Awaiting down payment. Submit within 30 minutes to keep these seats.',SUBMITTED:Number(booking.downPayment)>0?'Payment submitted. Your booking awaits Accounting approval.':'Booking submitted. Your booking awaits Accounting approval; no deposit is required.',CONFIRMED:'Payment confirmed. Your booking is confirmed.',EXPIRED:'The 30-minute payment hold expired. These seats have been released.',DECLINED:'Accounting declined the payment. These seats have been released.',NONE:'Booking confirmed.'};
    $('[data-hold-message]').textContent=booking.status==='CANCELLED'&&!['EXPIRED','DECLINED'].includes(booking.paymentState)?'Booking cancelled.':labels[booking.paymentState];
    const money=value=>'₱'+Number(value||0).toLocaleString(undefined,{minimumFractionDigits:2});
    $('[data-hold-price]').textContent=Number(booking.downPayment)===0?'No deposit required':booking.downPayment===null?'Price needs review':money(booking.downPayment);
    $('[data-hold-breakdown]').textContent=`${booking.guests} guests × ${money(booking.pricePerGuest)} · Total ${money(booking.total)}`;
    $('[data-hold-visit]').textContent=booking.date?`${new Intl.DateTimeFormat('en-PH',{dateStyle:'medium',timeZone:'Asia/Manila'}).format(new Date(booking.date+'T00:00:00+08:00'))} · ${booking.service==='LUNCH'?'Lunch':'Dinner'}${booking.arrivalTime?' · Arrival '+booking.arrivalTime:''}`:'';
    $('[data-hold-tables]').textContent=(booking.tables||[]).map(t=>`${t.name} · ${t.seats??t.capacity} reserved seats of ${t.capacity}`).join(' / ');
    $('[data-hold-message]').setAttribute('data-payment-state',booking.paymentState);
    $('[data-hold-method]').textContent='Payment method: '+({GCASH:'GCash',CARD:'Card',GIFT_COUPON:'Gift Coupon'}[booking.paymentMethod]||'Not provided');
    if(form.elements.paymentMethod && !form.elements.paymentMethod.value && booking.paymentMethod)form.elements.paymentMethod.value=booking.paymentMethod;
    form.elements.amount.min=booking.downPayment||0.01;form.elements.amount.max=booking.total||100000000;
    form.hidden=booking.paymentState!=='AWAITING'||booking.status!=='BOOKED';countdown();
    onStatus?.(booking);
  }
  async function load(){
    if(!access||!active()||busy)return;const current=version,loading=++loadVersion,credentials={...access};
    try{const result=await request('/api/public/booking-payment/status',{method:'POST',body:JSON.stringify(credentials)});if(current!==version||loading!==loadVersion)return;booking=result;offset=Date.parse(result.serverTime)-Date.now();error('');render();}
    catch(err){if(current===version&&loading===loadVersion){booking=null;form.hidden=true;$('.booking-payment-summary').hidden=true;$('[data-hold-countdown]').textContent='';missing=err.status===404;$('[data-hold-unavailable]').hidden=!missing;$('[data-hold-message]').hidden=missing;$('[data-hold-message]').textContent='Unable to load booking.';error(missing?'':err.message);}}
  }
  select.onchange=()=>{version++;access=records.find(r=>r.reference===select.value);clearDetails();load();};
  $('[data-hold-refresh]').onclick=load;
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy||!access||!booking||booking.paymentState!=='AWAITING'||booking.status!=='BOOKED')return;busy=true;loadVersion++;select.disabled=true;$('[data-hold-remove]').disabled=true;countdown();error('');const current=version;
    try{const result=await request('/api/public/booking-payment/submit',{method:'POST',body:JSON.stringify({...access,paymentReference:form.elements.paymentReference.value,paymentMethod:form.elements.paymentMethod.value,amount:Number(form.elements.amount.value)})});if(current!==version)return;booking=result;render();}
    catch(err){if(current===version)error(err.message);}
    finally{busy=false;select.disabled=false;$('[data-hold-remove]').disabled=false;form.querySelector('button').textContent='Submit payment for review';countdown();}
  });
  setInterval(()=>{if(active()&&!document.hidden){countdown();}},1000);
  setInterval(()=>{if(active()&&node.open&&!document.hidden&&!busy&&!missing)load();},10000);
  async function show(record){if(busy)return;version++;access=record;clearDetails();remember(record);open();await load();}
  return {show,remember,resume(open=true){if(records.length){access=records.at(-1);if(open)this.show(access);else{options();launcher.hidden=false;}}},reset(){version++;loadVersion++;access=null;booking=null;node.close();launcher.hidden=true;form.reset();if(staff){records=[];options();}}};
}

function createBookingPaymentReview({root,api,state,escapeHTML:escape,feedback,confirmAction}) {
  root.innerHTML='<div class="section-heading"><h3>Booking down payments</h3><button type="button" class="secondary" data-review-refresh>Refresh bookings</button></div><p data-review-status role="status"></p><div class="table-surface"><table><thead><tr><th>Guest &amp; booking</th><th>Payment method</th><th>Payment reference</th><th>Amount</th><th>Status / SMS</th><th>Actions</th></tr></thead><tbody></tbody></table></div>';
  let version=0,busy=false;
  async function load(){
    const current=++version,user=state.user?.id;root.hidden=state.user?.role!=='ACCOUNTANT';if(root.hidden)return;
    try{const result=await api('/api/booking-payments');if(current!==version||user!==state.user?.id)return;
      root.querySelector('tbody').innerHTML=result.bookings.map(b=>`<tr><td><strong>${escape(b.customer_name)}</strong><br>${escape(b.service_date)} · ${escape(b.service)}${b.arrival_time?' · Arrival '+escape(b.arrival_time):''} · ${b.guests} guests<br>${escape(b.phone)}<br>${escape(b.reference)}<br>${b.tables.map(t=>escape(t.name)+' ('+(t.seats??t.capacity)+' reserved seats of '+t.capacity+')').join(', ')}</td><td>${escape({GCASH:'GCash',CARD:'Card',GIFT_COUPON:'Gift Coupon'}[b.payment_method]||'Not provided')}</td><td>${escape(b.payment_reference||'No deposit required')}</td><td>₱${Number(b.payment_amount).toLocaleString(undefined,{minimumFractionDigits:2})}<br>Required: ₱${Number(b.down_payment).toLocaleString(undefined,{minimumFractionDigits:2})}<br>Total: ₱${Number(b.booking_total).toLocaleString(undefined,{minimumFractionDigits:2})}</td><td>${escape({SUBMITTED:'Awaiting review',CONFIRMED:'Confirmed',DECLINED:'Declined'}[b.payment_state])}${b.payment_state==='CONFIRMED'?'<br>SMS: '+escape({NOT_CONFIGURED:'Provider not connected',PENDING:'Queued',SENDING:'Sending',SENT:'Accepted by provider',FAILED:'Rejected — retry available',UNKNOWN:'Delivery uncertain — check provider'}[b.sms_status]||b.sms_status)+(b.segments_total>1?'<br>'+Number(b.segments_sent||0)+' / '+Number(b.segments_total)+' messages accepted':'')+(b.sms_error?'<br>'+escape(b.sms_error):''):''}</td><td>${b.payment_state==='SUBMITTED'?`<button type="button" class="primary" data-payment-review="CONFIRM" data-id="${b.id}">Approve booking</button> <button type="button" class="secondary" data-payment-review="DECLINE" data-id="${b.id}">Decline</button>`:b.payment_state==='CONFIRMED'&&['PENDING','NOT_CONFIGURED','FAILED','UNKNOWN'].includes(b.sms_status)?`<button type="button" class="secondary" data-payment-review="SMS" data-sms-uncertain="${b.sms_status==='UNKNOWN'}" data-id="${b.id}">Retry SMS</button>`:''}</td></tr>`).join('')||'<tr><td colspan="6">No booking payments</td></tr>';
      root.querySelector('[data-review-status]').textContent='';
    }catch(err){if(current===version)root.querySelector('[data-review-status]').textContent=err.message;}
  }
  root.querySelector('[data-review-refresh]').onclick=load;
  root.addEventListener('click',async event=>{
    const button=event.target.closest('[data-payment-review]');if(!button||busy)return;
    const action=button.dataset.paymentReview,user=state.user?.id;
    const retryUncertain=action==='SMS'&&button.dataset.smsUncertain==='true';
    if(retryUncertain&&!await confirmAction('The previous delivery could not be verified. Check the provider message history first. Retrying may send a duplicate message. Retry anyway?','Retry SMS'))return;
    if(action!=='SMS'&&!await confirmAction(action==='CONFIRM'?'Approve this booking? If a deposit is required, verify the payment in the payment account first. Approval confirms the reservation and queues its SMS.':'Decline this payment and release all reserved seats?',action==='CONFIRM'?'Confirm payment':'Decline payment'))return;
    if(state.user?.id!==user)return;busy=true;button.disabled=true;
    try{await api('/api/booking-payments/'+button.dataset.id+(action==='SMS'?'/sms':''),{method:'POST',body:JSON.stringify({action,...(retryUncertain?{retryUncertain:true}:{})})});if(state.user?.id===user){feedback(action==='SMS'?'SMS retry requested.':'Booking payment updated.');await load();}}
    catch(err){if(state.user?.id===user)feedback(err.message,true);}finally{busy=false;button.disabled=false;}
  });
  setInterval(()=>{if(state.task==='bookingPayments'&&state.user?.role==='ACCOUNTANT'&&!document.hidden&&!busy)load();},15000);
  return {load,reset(){version++;root.hidden=true;root.querySelector('tbody').innerHTML='';}};
}
