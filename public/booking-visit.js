function bookingServiceForTime(time,calendars,date) {
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return '';
  return ['LUNCH','DINNER'].find(service=>(calendars[service]?.days||[]).some(day=>(!date||day.date===date)&&day.open===true&&time>=day.start&&time<=day.end))||'';
}
function bookingArrivalIsPast(date,time,now=new Date()) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return false;
  return Date.parse(`${date}T${time}:00+08:00`)<=Number(now);
}
function bookingArrivalOptions(calendars,date,now=new Date()) {
  const options=new Map();
  for(const service of ['LUNCH','DINNER'])for(const day of calendars[service]?.days||[]) {
    if(!day.open||(date&&day.date!==date)||!day.start||!day.end)continue;
    const minutes=value=>Number(value.slice(0,2))*60+Number(value.slice(3));
    const start=minutes(day.start),end=minutes(day.end);
    for(let minute=start;minute<=end;minute++) {
      const value=`${String(Math.floor(minute/60)).padStart(2,'0')}:${String(minute%60).padStart(2,'0')}`;
      if(date&&bookingArrivalIsPast(date,value,now))continue;
      options.set(value,{value,service});
    }
  }
  return [...options.values()].sort((a,b)=>a.value.localeCompare(b.value));
}
function createBookingVisit({root,request,date,service,guests,onApply,onRefresh}) {
  const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const node=document.createElement('dialog');node.className='booking-dialog booking-visit-dialog';node.setAttribute('aria-labelledby','booking-visit-title');
  node.innerHTML=`<div class="approval-dialog-heading"><h2 id="booking-visit-title">Plan your visit</h2><button type="button" class="secondary" data-visit-close aria-label="Close visit planner">✕</button></div>
    <form>
    <fieldset class="booking-calendar"><legend>Choose a date</legend><div class="booking-calendar-heading"><button type="button" class="secondary" data-month-prev aria-label="Previous month">Previous</button><strong data-month-title></strong><button type="button" class="secondary" data-month-next aria-label="Next month">Next</button></div>
    <p data-calendar-status role="status" aria-live="polite"></p><div class="booking-calendar-week" aria-hidden="true"><span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span></div><div data-calendar-days class="booking-calendar-days" role="group" aria-label="Booking dates"></div>
    <div class="booking-calendar-legend"><span class="calendar-low">Less</span><span class="calendar-medium">Moderate</span><span class="calendar-high">Busy</span><span class="calendar-closed">Closed</span></div></fieldset>
    <p data-visit-date role="status"></p><div class="form-grid"><div class="booking-time-field"><span id="booking-time-label">Arrival time</span><div class="booking-time-picker" role="group" aria-labelledby="booking-time-label"><select data-time-hour aria-label="Arrival hour"><option value="11">11</option></select><span aria-hidden="true">:</span><input data-time-minute aria-label="Arrival minute" type="text" inputmode="numeric" maxlength="2" pattern="[0-5]?[0-9]" value="00" autocomplete="off" required><span data-time-period class="booking-time-period">AM</span></div><select name="arrivalTime" required hidden aria-label="Arrival time"><option value="11:00">11:00 AM</option></select></div><div class="booking-service-field"><span id="booking-service-label">Service</span><output data-visit-service aria-labelledby="booking-service-label" aria-live="polite">Lunch</output><select name="service" disabled hidden><option value="">Based on time</option><option value="LUNCH">Lunch</option><option value="DINNER">Dinner</option></select></div><label>People<input name="guests" type="number" min="1" max="112" step="1" inputmode="numeric" required></label></div><p data-visit-error class="form-error hidden" role="alert"></p><div class="booking-visit-footer"><button type="button" class="secondary" data-visit-refresh>Refresh availability</button><button type="submit" class="primary">Done</button></div></form>`;
  root.append(node);
  const $=s=>node.querySelector(s), form=$('form'), days=$('[data-calendar-days]');
  const summary=document.createElement('div');summary.className='booking-visit-summary';
  const summaryText=document.createElement('p'),edit=document.createElement('button');edit.type='button';edit.className='secondary';edit.textContent='Plan your visit';summary.append(summaryText,edit);
  root.querySelector('.booking-filters').hidden=true;
  root.querySelector('.booking-filters').after(summary);
  let month=today().slice(0,7), selected='',data,version=0,ready=false,arrivalTime='11:00',monthAnimation,calendars={};
  function renderTimePicker(){
    const field=form.elements.arrivalTime,hours=$('[data-time-hour]'),minutes=$('[data-time-minute]');
    const available=[...field.options].map(option=>option.value).filter(Boolean);
    const hourValues=[...new Set(available.map(value=>value.slice(0,2)))];hours.replaceChildren();
    for(const period of ['AM','PM']){const group=document.createElement('optgroup');group.label=period;for(const value of hourValues.filter(value=>(Number(value)>=12?'PM':'AM')===period)){const option=document.createElement('option');option.value=value;option.textContent=String(Number(value)%12||12);option.setAttribute('aria-label',option.textContent+' '+period);group.append(option);}if(group.children.length)hours.append(group);}
    hours.disabled=!hourValues.length;if(hourValues.length)hours.value=field.value.slice(0,2);
    $('[data-time-period]').textContent=field.value?(Number(field.value.slice(0,2))>=12?'PM':'AM'):'—';
    minutes.disabled=!available.length;minutes.value=field.value.slice(3);minutes.setCustomValidity('');minutes.setAttribute('aria-invalid','false');
  }
  function refreshTimes(){
    const field=form.elements.arrivalTime,previous=field.value||arrivalTime,options=bookingArrivalOptions(calendars,selected);
    field.replaceChildren();
    for(const service of ['LUNCH','DINNER']){const group=document.createElement('optgroup');group.label=service==='LUNCH'?'Lunch':'Dinner';for(const time of options.filter(option=>option.service===service)){const option=document.createElement('option');option.value=time.value;const hour=Number(time.value.slice(0,2));option.textContent=`${hour%12||12}:${time.value.slice(3)} ${hour>=12?'PM':'AM'}`;group.append(option);}if(group.children.length)field.append(group);}
    if(!options.length){const option=document.createElement('option');option.value='';option.textContent='No available times';field.append(option);}
    field.value=options.some(option=>option.value===previous)?previous:options[0]?.value||'';
    renderTimePicker();
  }
  function inferService(){const time=form.elements.arrivalTime.value;const inferred=bookingServiceForTime(time,calendars,selected);form.elements.service.value=inferred;const serviceLabel=inferred==='LUNCH'?'Lunch':inferred==='DINNER'?'Dinner':'—';$('[data-visit-service]').textContent=serviceLabel;const invalid=time&&!inferred&&Object.keys(calendars).length;const past=selected&&bookingArrivalIsPast(selected,time);const message=past?'That arrival time has passed. Choose a later time or a future date.':invalid?'This time is outside operating hours for your selected date.':'';form.elements.arrivalTime.setCustomValidity(message);error(message);data=calendars[inferred||'LUNCH'];}
  const escape=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function error(message){$('[data-visit-error]').textContent=message;$('[data-visit-error]').classList.toggle('hidden',!message);}
  function earliest(){const value=new Date(today()+'T00:00:00Z');if(Number(form.elements.guests.value)>25)value.setUTCDate(value.getUTCDate()+3);return value.toISOString().slice(0,10);}
  function selectedDay(){return data?.days.find(day=>day.date===selected);}
  function updateDone(){const day=selectedDay(),count=Number(form.elements.guests.value);form.querySelector('[type="submit"]').disabled=!day||day.open===false||selected<earliest()||!Number.isInteger(count)||count<1||count>112||day.remaining<count||!form.elements.arrivalTime.value||!form.elements.arrivalTime.validity.valid;}
  function details(){
    const day=selectedDay(),field=form.elements.arrivalTime;
    field.removeAttribute('min');field.removeAttribute('max');field.setCustomValidity('');
    inferService();
    $('[data-visit-date]').textContent=selected?new Intl.DateTimeFormat('en-PH',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(selected+'T00:00:00Z')):'';
    updateDone();
  }
  function render(){
    $('[data-month-title]').textContent=new Intl.DateTimeFormat('en-PH',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T00:00:00Z'));
    $('[data-month-prev]').disabled=month<=today().slice(0,7);
    $('[data-month-next]').disabled=month>='2199-12';
    if(!data)return;
    const offset=new Date(month+'-01T00:00:00Z').getUTCDay();
    days.innerHTML='<span aria-hidden="true"></span>'.repeat(offset)+data.days.map(day=>{
      const blocked=day.open===false||day.date<earliest()||day.remaining<Number(form.elements.guests.value);
      const state=day.open===false?'closed':day.level.toLowerCase();
      const label=day.open===false?'Closed':day.remaining===0?'Full':({LOW:'Less',MEDIUM:'Moderate',HIGH:'Busy'}[day.level]);
      return `<button type="button" class="booking-calendar-day calendar-${state}" data-visit-day="${escape(day.date)}" aria-pressed="${day.date===selected}" aria-label="${escape(day.date)} · ${escape(day.label)} · ${label} · ${day.remaining} of ${day.capacity} seats available" ${blocked?'disabled':''}><strong>${Number(day.date.slice(-2))}</strong><span>${label}</span></button>`;
    }).join('')+'<span aria-hidden="true"></span>'.repeat(42-offset-data.days.length);details();
  }
  async function load(direction=0){
    $('[data-visit-refresh]').disabled=true;
    const current=++version;data=null;calendars={};monthAnimation?.cancel();days.inert=true;days.setAttribute('aria-busy','true');error('');$('[data-calendar-status]').textContent='Loading calendar…';form.querySelector('[type="submit"]').disabled=true;render();
    try{const results=await Promise.all(['LUNCH','DINNER'].map(service=>request(`/api/public/booking-calendar?month=${month}&service=${service}`)));if(current!==version)return;calendars={LUNCH:results[0],DINNER:results[1]};refreshTimes();inferService();render();days.setAttribute('aria-busy','false');if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)monthAnimation=days.animate?.([{opacity:.4,transform:`translateX(${direction*8}px)`},{opacity:1,transform:'translateX(0)'}],{duration:180,easing:'ease-out'});$('[data-calendar-status]').textContent=results[0].configured?'':'Operating hours unavailable.';}
    catch(err){if(current===version){$('[data-calendar-status]').textContent='Calendar unavailable. Try another month or reopen the planner.';error(err.message);}}
    finally{if(current===version){$('[data-visit-refresh]').disabled=false;days.setAttribute('aria-busy','false');days.inert=!data;updateDone();}}
  }
  function move(delta){const value=new Date(month+'-01T00:00:00Z');value.setUTCMonth(value.getUTCMonth()+delta);month=value.toISOString().slice(0,7);selected='';load(delta);}
  $('[data-month-prev]').onclick=()=>move(-1);$('[data-month-next]').onclick=()=>move(1);
  $('[data-visit-refresh]').onclick=async()=>{const button=$('[data-visit-refresh]');button.textContent='Refreshing…';try{await Promise.all([load(),onRefresh?.()]);}finally{button.textContent='Refresh availability';}};
  form.elements.service.onchange=()=>load();form.elements.guests.oninput=()=>{render();if(Number(form.elements.guests.value)>25&&selected<earliest())error('Groups of 26–112 require at least 3 days’ advance notice.');};
  form.elements.arrivalTime.oninput=()=>{error('');inferService();render();updateDone();};
  form.elements.arrivalTime.onchange=form.elements.arrivalTime.oninput;
  $('[data-time-hour]').onchange=()=>{const field=form.elements.arrivalTime,hour=$('[data-time-hour]').value,minute=$('[data-time-minute]').value;const options=[...field.options].map(option=>option.value).filter(value=>value.startsWith(hour+':'));field.value=options.includes(hour+':'+minute)?hour+':'+minute:options[0]||'';renderTimePicker();field.oninput();};
  $('[data-time-minute]').oninput=()=>{
    const minutes=$('[data-time-minute]'),field=form.elements.arrivalTime;
    const valid=/^\d{1,2}$/.test(minutes.value)&&Number(minutes.value)<60;
    const value=$('[data-time-hour]').value+':'+minutes.value.padStart(2,'0');
    const available=valid&&[...field.options].some(option=>option.value===value);
    const message=!valid?'Enter minutes from 00 to 59.':!available?'This time is outside available operating hours.':'';
    minutes.setCustomValidity(message);minutes.setAttribute('aria-invalid',message?'true':'false');field.value=available?value:'';
    if(message){error(message);updateDone();}else field.oninput();
  };
  $('[data-time-minute]').onblur=()=>{const minutes=$('[data-time-minute]');if(minutes.value&&minutes.validity.valid)minutes.value=minutes.value.padStart(2,'0');};
  $('[data-time-minute]').onfocus=()=>{$('[data-time-minute]').select();};
  days.onclick=event=>{const button=event.target.closest('[data-visit-day]');if(!button||button.disabled)return;selected=button.dataset.visitDay;error('');refreshTimes();inferService();render();};
  form.addEventListener('submit',event=>{
    event.preventDefault();const day=selectedDay(),count=Number(form.elements.guests.value);
    inferService();
    if(!day||day.open===false||selected<earliest()||day.remaining<count){error('Choose an available date that fits your party. Groups of 26–112 require 3 days’ notice.');return;}
    if(!form.elements.arrivalTime.value||!form.elements.arrivalTime.validity.valid||!form.reportValidity())return;
    date.value=selected;date.min=earliest();service.value=form.elements.service.value;guests.value=String(count);arrivalTime=form.elements.arrivalTime.value;ready=true;
    summaryText.textContent=`${selected} · ${service.value==='LUNCH'?'Lunch':'Dinner'} · ${arrivalTime} · ${count} ${count===1?'guest':'guests'}`;edit.textContent='Edit visit';node.close();onApply();
  });
  function open(){selected=ready?date.value:'';month=(selected||today()).slice(0,7);form.elements.service.value=service.value;form.elements.guests.value=guests.value;form.elements.arrivalTime.value=arrivalTime;if(!node.open)node.showModal();load();}
  edit.onclick=open;$('[data-visit-close]').onclick=()=>node.close();
  summaryText.textContent='';
  return {open,get ready(){return ready;},get arrivalTime(){return arrivalTime;},get hours(){return selectedDay();}};
}
if(typeof module!=='undefined')module.exports={bookingServiceForTime,bookingArrivalIsPast,bookingArrivalOptions};
