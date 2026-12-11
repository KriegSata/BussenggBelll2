function createTableBookings({root,request,staff=false,active=()=>true}) {
  const escape = value => String(value ?? '').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const bundleDate = () => {const date=new Date(today()+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+3);return date.toISOString().slice(0,10);};
  const key = () => [...crypto.getRandomValues(new Uint8Array(18))].map(n=>n.toString(16).padStart(2,'0')).join('');
  root.innerHTML = `<div class="card booking-board">
    <div class="section-heading"><h3>Tables &amp; rooms</h3><div class="booking-actions">${staff ? '<a class="secondary booking-guest-link" href="/book.html" target="_blank" rel="noopener">Guest booking page</a>' : ''}<button type="button" class="secondary" data-booking-refresh>Refresh availability</button></div></div>
    <div class="booking-filters"><label>Date<input data-booking-date type="date" required value="${today()}" ${staff?'':`min="${today()}"`}></label><label>Service<select data-booking-service><option value="LUNCH">Lunch</option><option value="DINNER">Dinner</option></select></label><label>Guests<input data-booking-guests type="number" min="1" max="112" value="1" inputmode="numeric"></label></div>
    <div class="booking-guide"><button type="button" class="secondary" data-booking-bundle>Group booking · 26–112 guests</button></div>
    <section data-booking-confirmation class="booking-confirmation" role="status" tabindex="-1" hidden></section><div data-booking-next-actions class="booking-actions booking-next-actions" hidden><button type="button" class="primary" data-booking-view>View booking</button><button type="button" class="secondary" data-booking-copy>Copy reference</button><button type="button" class="secondary" data-booking-another>Book another visit</button></div><p data-booking-status role="status" aria-live="polite"></p><div data-booking-grid class="booking-grid"></div>
    </div><dialog class="booking-dialog" aria-label="Table booking"><div class="approval-dialog-heading"><h2 data-booking-title></h2><button type="button" class="secondary" data-booking-close aria-label="Close booking">✕</button></div><div data-booking-details></div>
    <form data-booking-form><div class="form-grid"><label>Name<input name="name" autocomplete="name" maxlength="100" required></label><label>Phone number<input name="phone" type="tel" autocomplete="tel" maxlength="30" required></label><label>Choose arrival time<input name="arrivalTime" type="time" step="60" required></label><label>Payment method<select name="paymentMethod" required><option value="">Choose payment method</option><option value="GCASH">GCash</option><option value="CARD">Card</option><option value="GIFT_COUPON">Gift Coupon</option></select></label><label>Guests<input name="guests" type="number" min="1" required inputmode="numeric"></label></div><p data-booking-payment hidden>Bookings for 4 or more guests require a down payment. Seats are held for 30 minutes while you pay and submit your payment reference.</p><p class="form-error hidden" role="alert" data-booking-error></p><div class="booking-actions"><button type="submit" class="primary">Book now</button></div></form><div data-booking-controls class="booking-actions"></div></dialog>
    <div class="booking-toast" role="status" aria-live="polite" hidden><button type="button" aria-label="Dismiss notification">✕</button><span></span></div>`;
  const $ = selector => root.querySelector(selector);
  const date = $('[data-booking-date]'), service = $('[data-booking-service]'), guests = $('[data-booking-guests]');
  const grid = $('[data-booking-grid]'), status = $('[data-booking-status]'), dialog = $('dialog'), form = $('form');
  if(staff)dialog.insertBefore($('[data-booking-controls]'),form);
  let tables = [], selected, selectionSlot, attempt, generation=0, stationVersion=0, busy=false, timer, swipe,depositPercentage=50,lastSaved;
  const endpoint = staff ? '/api/table-bookings' : '/api/public/table-bookings';
  const labels = {AVAILABLE:'Available',BOOKED:'Booked',SEATED:'Seated',HELD:'Held · awaiting payment',REVIEW:'Payment under review'};
  const checkout=createGuestBookingPayment({root,request,staff,active,onBookAnother:()=>visit?.open(),onStatus:booking=>{if(lastSaved?.access.reference===booking.reference){lastSaved.result=booking;receipt();}},onForget:reference=>{if(lastSaved?.access.reference===reference){lastSaved=null;$('[data-booking-confirmation]').hidden=true;$('[data-booking-next-actions]').hidden=true;}}});
  const visit=staff?null:createBookingVisit({root,request,date,service,guests,onApply:()=>{collapseMore();load();},onRefresh:()=>load()});
  if(!staff){$('[data-booking-refresh]').hidden=true;$('[data-booking-bundle]').hidden=true;checkout.resume(false);visit.open();}
  function collapseMore(){grid.querySelector?.('.booking-more-options')?.removeAttribute('open');}
  function receipt(){
    if(!lastSaved)return;const {body,access,tableName,result}=lastSaved;
    const titles={AWAITING:'Seats held · payment needed',SUBMITTED:'Booking awaiting Accounting approval',CONFIRMED:'Booking confirmed',NONE:'Booking confirmed',EXPIRED:'Payment hold expired',DECLINED:'Payment declined'};
    const cancelled=result.status==='CANCELLED'&&!['EXPIRED','DECLINED'].includes(result.paymentState);
    const message=cancelled?'Booking cancelled':titles[result.paymentState]||'Booking saved';
    const hint=result.paymentState==='AWAITING'?'Submit your down payment before the hold expires.':result.paymentState==='SUBMITTED'?'Your seats remain reserved while Accounting reviews your booking.':result.paymentState==='EXPIRED'||result.paymentState==='DECLINED'?'These seats have been released.':'';
    const confirmation=$('[data-booking-confirmation]');confirmation.hidden=false;confirmation.innerHTML=`<h3>${escape(message)}</h3><p>${escape(tableName)} · ${escape(body.date)} · ${escape(body.service.toLowerCase())} · ${escape(body.arrivalTime)} · ${body.guests} guests</p>${hint?`<p class="booking-receipt-note">${escape(hint)}</p>`:''}<div class="booking-receipt-reference"><span>Reference</span><code>${escape(access.reference)}</code></div>`;
    $('[data-booking-next-actions]').hidden=staff;
    $('[data-booking-view]').textContent=result.paymentState==='AWAITING'?'Continue to payment':'View booking';
  }
  function notice(message) {
    const toast=$('.booking-toast');clearTimeout(timer);toast.hidden=false;
    toast.querySelector('span').textContent=message;timer=setTimeout(()=>{toast.hidden=true;},4000);
  }
  $('.booking-toast button').onclick=()=>{$('.booking-toast').hidden=true;clearTimeout(timer);};
  $('.booking-toast').addEventListener('pointerdown',event=>{if(event.pointerType==='touch')swipe={x:event.clientX,y:event.clientY};});
  $('.booking-toast').addEventListener('pointerup',event=>{if(swipe&&Math.abs(event.clientX-swipe.x)>=60&&Math.abs(event.clientX-swipe.x)>Math.abs(event.clientY-swipe.y)*1.5)$('.booking-toast button').click();swipe=null;});
  $('.booking-toast').addEventListener('pointercancel',()=>{swipe=null;});
  function render() {
    const moreOpen=grid.querySelector?.('.booking-more-options')?.open;
    const count = Number(guests.value);
    const validCount = Number.isInteger(count)&&count>0&&count<=112;
    const bundle = validCount&&count>25;
    const seats=t=>t.available_seats ?? (t.status==='AVAILABLE'?t.capacity:0);
    const available = validCount ? tables.filter(t=>seats(t)>=count) : [];
    const closestCapacity = Math.min(...available.map(t=>seats(t)));
    const matches = available.filter(t=>seats(t)===closestCapacity);
    const totalAvailableSeats = tables.reduce((sum,t)=>sum+seats(t),0);
    const visible = staff ? [...tables].sort((a,b)=>Number(matches.includes(b))-Number(matches.includes(a))) : available.sort((a,b)=>seats(a)-seats(b));
    status.textContent = !validCount ? 'Enter between 1 and 112 guests.' : bundle ? `Bundle booking · ${count} guests · Book at least 3 days in advance (from ${bundleDate()}).` : `${matches.length} closest-fit ${matches.length===1?'option':'options'} available${matches.length?` · ${totalAvailableSeats} total seats available`:''} · ${date.value} · ${service.options[service.selectedIndex].text}`;
    if(!staff&&validCount&&!bundle)status.textContent=visible.length?'Choose a table or room':'No matching tables or rooms';
    const tileMarkup = visible.map(table=>{
      const fits = Number.isInteger(count)&&count>0&&count<=seats(table);
      const disabled = !staff && (!fits||date.value<today());
      return `<button type="button" class="booking-tile booking-${table.status.toLowerCase()}" data-booking-table="${table.id}" ${disabled?'disabled':''}>${table.kind==='ROOM'?'<span class="booking-kind">Air-conditioned room</span>':''}<strong>${escape(table.name)}</strong><span class="booking-capacity">Good for ${table.capacity} pax</span><span>${seats(table)} of ${table.capacity} seats available</span><span class="booking-badge">${labels[table.status]}</span>${matches.includes(table)?'<span class="booking-kind">Closest fit</span>':''}${staff?(table.bookings||[]).map(b=>`<span>${escape(b.customer_name)} · ${b.reserved_seats} seats · ${escape(b.arrival_time||'Time not provided')}</span>`).join(''):''}${!fits?'<span class="booking-fit">Too small for this party</span>':''}</button>`;
    });
    grid.innerHTML=!staff&&!bundle&&matches.length&&visible.length>matches.length
      ?tileMarkup.slice(0,matches.length).join('')+`<details class="booking-more-options" ${moreOpen?'open':''}><summary>More tables &amp; rooms (${visible.length-matches.length})</summary><div class="booking-grid">${tileMarkup.slice(matches.length).join('')}</div></details>`
      :tileMarkup.join('');
    if(bundle) {
      const plan=planTableBundle(tables,count), capacity=plan.reduce((sum,t)=>sum+seats(t),0);
      grid.innerHTML=`<button type="button" class="booking-tile booking-available" data-booking-table="bundle" ${!plan.length||date.value<bundleDate()?'disabled':''}><strong>Bundle booking</strong><span class="booking-capacity">${plan.length?`Good for ${capacity} pax`:`${count} guests`}</span><span>${count} guests</span><span>${plan.length?`${plan.length} tables & rooms · ${capacity} seats`:'Not enough capacity available'}</span><span class="booking-kind">${plan.map(t=>escape(t.name)).join(' · ')}</span><span class="booking-badge">${date.value<bundleDate()?'Requires 3 days’ advance notice':plan.length?'Available':'Unavailable'}</span></button>`+grid.innerHTML;
    }
    if(!grid.innerHTML)grid.innerHTML=`<p>${validCount?'No available table or room fits this party. Choose another date or service.':'Enter between 1 and 112 guests to see matching tables.'}</p>`;
  }
  async function load() {
    const current=++generation;
    try {
      const result=await request(`${endpoint}?date=${encodeURIComponent(date.value)}&service=${service.value}`);
      if(current!==generation||!active())return;
      tables=result.tables;depositPercentage=result.depositPercentage??50;render();
    } catch(error) {
      if(current!==generation||!active())return;
      tables=[];grid.innerHTML='';status.textContent=error.message;
    }
  }
  function error(message) { const el=$('[data-booking-error]');el.textContent=message;el.classList.toggle('hidden',!message); }
  function close() {if(!busy)dialog.close();}
  $('[data-booking-close]').onclick=close;
  $('[data-booking-view]').onclick=()=>{if(lastSaved)checkout.show(lastSaved.access);};
  $('[data-booking-copy]').onclick=async()=>{if(!lastSaved)return;try{await navigator.clipboard.writeText(lastSaved.access.reference);notice('Booking reference copied.');}catch{notice('Select and copy the reference shown in your booking summary.');}};
  $('[data-booking-another]').onclick=()=>{guests.value='1';date.min=today();collapseMore();if(visit)visit.open();else load();};
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  for(const input of [date,service])input.addEventListener('change',()=>{close();tables=[];grid.innerHTML='';status.textContent='Loading tables…';load();});
  guests.addEventListener('input',()=>{if(!staff)date.min=Number(guests.value)>25?bundleDate():today();render();});
  function updatePaymentRequirement() {
    const count=Number(form.elements.guests.value),field=form.elements.guests;
    const required=count>=4&&depositPercentage>0;
    if(selected.bundle) {
      const plan=planTableBundle(tables,count);
      field.setCustomValidity(Number.isInteger(count)&&count>=26&&!plan.length?'Not enough seats are available for this group. Choose another date or service.':'');
      $('[data-booking-details]').textContent=`${selectionSlot.date} · ${selectionSlot.service.toLowerCase()} · ${plan.length} tables & rooms · ${plan.reduce((sum,t)=>sum+t.available_seats,0)} seats available`;
    } else {
      field.setCustomValidity(count>selected.available_seats?`Only ${selected.available_seats} seats remain at this table. Choose a larger table or change the guest count above the table list.`:'');
    }
    $('[data-booking-payment]').hidden=!required;
    const rate=[0,6].includes(new Date(selectionSlot.date+'T00:00:00Z').getUTCDay())?599:549;
    const total=rate*Number(form.elements.guests.value);
    $('[data-booking-payment]').textContent=`₱${rate} per guest · Total ₱${total.toLocaleString()} · Required down payment (${depositPercentage}%): ₱${(Math.round(total*depositPercentage)/100).toLocaleString(undefined,{minimumFractionDigits:2})}. Your seats are held for 30 minutes while you pay and submit the payment reference.`;
    form.querySelector('[type="submit"]').textContent=required?'Hold seats for 30 minutes':'Submit booking for approval';
  }
  form.elements.guests.addEventListener('input',updatePaymentRequirement);
  $('[data-booking-bundle]').onclick=()=>{guests.value='50';date.min=staff?'':bundleDate();if(date.value<bundleDate())date.value=bundleDate();close();if(visit)visit.open();else load();};
  $('[data-booking-refresh]').onclick=()=>{close();tables=[];grid.innerHTML='';status.textContent='Loading tables…';load();};
  grid.addEventListener('click',event=>{
    const button=event.target.closest('[data-booking-table]');if(!button||busy)return;
    if(!staff&&typeof visit!=='undefined'&&visit&&!visit.ready){visit.open();return;}
    selected=button.dataset.bookingTable==='bundle'?{id:0,bundle:true,name:'Bundle booking',status:'AVAILABLE',capacity:planTableBundle(tables,Number(guests.value)).reduce((sum,t)=>sum+t.capacity,0),available_seats:planTableBundle(tables,Number(guests.value)).reduce((sum,t)=>sum+t.available_seats,0)}:tables.find(t=>String(t.id)===button.dataset.bookingTable);if(!selected)return;
    selectionSlot={date:date.value,service:service.value};attempt=null;form.reset();error('');
    if(!staff&&typeof visit!=='undefined'&&visit?.arrivalTime){form.elements.arrivalTime.value=visit.arrivalTime;form.elements.arrivalTime.min=visit.hours?.start||'';form.elements.arrivalTime.max=visit.hours?.end||'';form.elements.arrivalTime.readOnly=true;}
    $('[data-booking-title]').textContent=selected.name;
    $('[data-booking-details]').innerHTML=`<p>${escape(date.value)} · ${service.options[service.selectedIndex].text} · ${selected.available_seats} seats available${selected.bundle?'':` of ${selected.capacity}`}</p>`;
    $('[data-booking-controls]').innerHTML='';
    form.hidden=selected.available_seats<1;
    if(!form.hidden) {
      form.elements.guests.value=String(Math.min(selected.available_seats,Math.max(1,Number(guests.value)||1)));
      form.elements.guests.min=selected.bundle?26:1;
      form.elements.guests.max=selected.bundle?112:selected.available_seats;
      updatePaymentRequirement();
      form.querySelector('[type="submit"]').disabled=date.value<today();
    }
    if(staff&&(selected.bookings||[]).length) {
      const isToday=date.value===today();
      $('[data-booking-controls]').innerHTML=selected.bookings.map(b=>`<section class="booking-party"><h3>${escape(b.customer_name)}</h3><dl class="booking-summary"><dt>Arrival</dt><dd>${escape(b.arrival_time||'Not provided')}</dd><dt>Seats here</dt><dd>${b.reserved_seats} of ${selected.capacity}</dd><dt>Party</dt><dd>${b.guests} guests${b.bundle_size>1?' · Bundle of '+b.bundle_size+' tables & rooms':''}</dd><dt>Status</dt><dd>${labels[b.status]}</dd><dt>Phone</dt><dd>${escape(b.phone)}</dd><dt>Reference</dt><dd>${escape(b.reference)}</dd></dl><div class="booking-actions">${['BOOKED','HELD','REVIEW'].includes(b.status)?`${isToday&&b.status==='BOOKED'?`<button type="button" class="primary" data-booking-action="SEATED" data-booking-id="${b.booking_id}">Mark seated</button>`:''}<button type="button" class="secondary" data-booking-action="CANCELLED" data-booking-id="${b.booking_id}" data-booking-name="${escape(b.customer_name)}">Cancel booking</button>`:(isToday?`<button type="button" class="primary" data-booking-action="COMPLETED" data-booking-id="${b.booking_id}">Complete &amp; free seats</button>`:'')}</div></section>`).join('')+'<p class="form-error hidden" role="alert" data-booking-action-error></p>';
    }
    dialog.showModal();
  });
  function lock(value) {busy=value;dialog.querySelectorAll('button,input,select').forEach(el=>{el.disabled=value;});}
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy||!selected)return;
    const version=stationVersion;
    const body={...selectionSlot,tableId:selected.id,...(selected.bundle?{bundle:true}:{}),name:form.elements.name.value.trim(),phone:form.elements.phone.value.trim(),guests:Number(form.elements.guests.value),arrivalTime:form.elements.arrivalTime.value,paymentMethod:form.elements.paymentMethod.value};
    const fingerprint=JSON.stringify(body);if(attempt?.fingerprint!==fingerprint)attempt={fingerprint,key:key()};
    lock(true);error('');
    try {
      const result=await request(endpoint,{method:'POST',body:JSON.stringify({...body,key:attempt.key})});
      if(version!==stationVersion)return;
      dialog.close();notice(result.paymentState==='AWAITING'?'Seats held for 30 minutes.':'Booking submitted for Accounting approval.');
      const access={key:attempt.key,reference:result.reference,label:`${body.date} · ${body.service.toLowerCase()} · ${body.guests} guests`};
      lastSaved={access,body,tableName:selected.name,result};receipt();checkout.remember(access);collapseMore();
      await load();
      if(version!==stationVersion)return;
      if(result.paymentState!=='NONE')await checkout.show(access);
      else if(!staff){$('[data-booking-confirmation]').focus();$('[data-booking-confirmation]').scrollIntoView({behavior:'smooth',block:'nearest'});}
      $('[data-booking-another]').hidden=staff;
      attempt=null;
    } catch(err) {if(version===stationVersion){error(err.message);if(err.status===409)await load();}}
    finally {lock(false);}
  });
  $('[data-booking-controls]').addEventListener('click',async event=>{
    const button=event.target.closest('[data-booking-action]'),action=button?.dataset.bookingAction;if(!action||busy)return;
    const version=stationVersion;
    if(action==='CANCELLED'&&!window.confirm(`Cancel the booking for ${button.dataset.bookingName}?`))return;
    lock(true);
    try {await request(`/api/table-bookings/${button.dataset.bookingId}`,{method:'POST',body:JSON.stringify({status:action})});if(version!==stationVersion)return;dialog.close();notice(action==='SEATED'?'Guests seated.':'Reserved seats released.');await load();}
    catch(err){if(version===stationVersion){const el=$('[data-booking-action-error]');el.textContent=err.message;el.classList.remove('hidden');}}
    finally{lock(false);}
  });
  setInterval(()=>{if(active()&&!document.hidden&&!busy&&!dialog.open)load();},30000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&active()&&!busy)load();});
  return {load,reset(){checkout.reset();generation++;stationVersion++;tables=[];selected=null;attempt=null;lastSaved=null;$('[data-booking-next-actions]').hidden=true;grid.innerHTML='';status.textContent='';dialog.close();form.reset();$('[data-booking-details]').innerHTML='';$('[data-booking-confirmation]').textContent='';$('[data-booking-confirmation]').hidden=true;$('.booking-toast').hidden=true;}};
}

if (document.querySelector('#guest-booking-root')) {
  // The browser shows its standard confirmation after the guest interacts with the page.
  // A refresh starts a fresh form; previously created bookings stay in browser storage.
  window.addEventListener('beforeunload',event=>{event.preventDefault();event.returnValue='';});
  const request = async (path,options={}) => {
    const response=await fetch(path,{...options,headers:{'content-type':'application/json'},signal:AbortSignal.timeout(12000)});
    const body=await response.json();if(!response.ok)throw Object.assign(new Error(body.error||'Could not load bookings.'),{status:response.status});return body;
  };
  const bookings=createTableBookings({root:document.querySelector('#guest-booking-root'),request});bookings.load();
}
