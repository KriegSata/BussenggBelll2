function createBookingVisit({root,request,date,service,guests,onApply}) {
  const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const node=document.createElement('dialog');node.className='booking-dialog booking-visit-dialog';node.setAttribute('aria-labelledby','booking-visit-title');
  node.innerHTML=`<div class="approval-dialog-heading"><h2 id="booking-visit-title">Plan your visit</h2><button type="button" class="secondary" data-visit-close aria-label="Close visit planner">✕</button></div>
    <form>
    <fieldset class="booking-calendar"><legend>Choose a date</legend><div class="booking-calendar-heading"><button type="button" class="secondary" data-month-prev aria-label="Previous month">Previous</button><strong data-month-title></strong><button type="button" class="secondary" data-month-next aria-label="Next month">Next</button></div>
    <p data-calendar-status role="status" aria-live="polite"></p><div class="booking-calendar-week" aria-hidden="true"><span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span></div><div data-calendar-days class="booking-calendar-days" role="group" aria-label="Booking dates"></div>
    <div class="booking-calendar-legend"><span class="calendar-low">Less</span><span class="calendar-medium">Moderate</span><span class="calendar-high">Busy</span><span class="calendar-closed">Closed</span></div></fieldset>
    <p data-visit-date role="status"></p><div class="form-grid"><label>Service<select name="service" required><option value="LUNCH">Lunch</option><option value="DINNER">Dinner</option></select></label><label>Arrival time<input name="arrivalTime" type="time" step="60" required></label><label>People<input name="guests" type="number" min="1" max="112" step="1" inputmode="numeric" required></label></div><p data-visit-error class="form-error hidden" role="alert"></p><button type="submit" class="primary">Done</button></form>`;
  root.append(node);
  const $=s=>node.querySelector(s), form=$('form'), days=$('[data-calendar-days]');
  const summary=document.createElement('div');summary.className='booking-visit-summary';
  const summaryText=document.createElement('p'),edit=document.createElement('button');edit.type='button';edit.className='secondary';edit.textContent='Choose date & visit details';summary.append(summaryText,edit);
  root.querySelector('.booking-filters').hidden=true;
  root.querySelector('.booking-filters').after(summary);
  let month=today().slice(0,7), selected='',data,version=0,ready=false,arrivalTime='',monthAnimation;
  const escape=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function error(message){$('[data-visit-error]').textContent=message;$('[data-visit-error]').classList.toggle('hidden',!message);}
  function earliest(){const value=new Date(today()+'T00:00:00Z');if(Number(form.elements.guests.value)>25)value.setUTCDate(value.getUTCDate()+3);return value.toISOString().slice(0,10);}
  function selectedDay(){return data?.days.find(day=>day.date===selected);}
  function details(){
    const day=selectedDay(),field=form.elements.arrivalTime;
    field.removeAttribute('min');field.removeAttribute('max');field.setCustomValidity('');
    if(day?.start){field.min=day.start;field.max=day.end;}
    $('[data-visit-date]').textContent=selected?`Selected date: ${new Intl.DateTimeFormat('en-PH',{dateStyle:'full',timeZone:'UTC'}).format(new Date(selected+'T00:00:00Z'))}`:'';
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
    const current=++version;data=null;monthAnimation?.cancel();days.inert=true;days.setAttribute('aria-busy','true');error('');$('[data-calendar-status]').textContent='Loading calendar…';form.querySelector('[type="submit"]').disabled=true;render();
    try{const result=await request(`/api/public/booking-calendar?month=${month}&service=${form.elements.service.value}`);if(current!==version)return;data=result;render();days.setAttribute('aria-busy','false');if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)monthAnimation=days.animate?.([{opacity:.4,transform:`translateX(${direction*8}px)`},{opacity:1,transform:'translateX(0)'}],{duration:180,easing:'ease-out'});$('[data-calendar-status]').textContent=result.configured?'':'Operating hours unavailable.';}
    catch(err){if(current===version){$('[data-calendar-status]').textContent='Calendar unavailable. Try another month or reopen the planner.';error(err.message);}}
    finally{if(current===version){days.setAttribute('aria-busy','false');days.inert=!data;form.querySelector('[type="submit"]').disabled=!data;}}
  }
  function move(delta){const value=new Date(month+'-01T00:00:00Z');value.setUTCMonth(value.getUTCMonth()+delta);month=value.toISOString().slice(0,7);load(delta);}
  $('[data-month-prev]').onclick=()=>move(-1);$('[data-month-next]').onclick=()=>move(1);
  form.elements.service.onchange=()=>load();form.elements.guests.oninput=()=>{render();error(Number(form.elements.guests.value)>25?'Groups of 26–112 require at least 3 days’ advance notice.':'');};
  days.onclick=event=>{const button=event.target.closest('[data-visit-day]');if(!button||button.disabled)return;selected=button.dataset.visitDay;error('');render();};
  form.addEventListener('submit',event=>{
    event.preventDefault();const day=selectedDay(),count=Number(form.elements.guests.value);
    if(!day||day.open===false||selected<earliest()||day.remaining<count){error('Choose an available date that fits your party. Groups of 26–112 require 3 days’ notice.');return;}
    if(!form.reportValidity())return;
    date.value=selected;date.min=earliest();service.value=form.elements.service.value;guests.value=String(count);arrivalTime=form.elements.arrivalTime.value;ready=true;
    summaryText.textContent=`${selected} · ${service.value==='LUNCH'?'Lunch':'Dinner'} · ${arrivalTime} · ${count} ${count===1?'guest':'guests'}`;edit.textContent='Change visit details';node.close();onApply();
  });
  function open(){selected=ready?date.value:'';month=(selected||today()).slice(0,7);form.elements.service.value=service.value;form.elements.guests.value=guests.value;form.elements.arrivalTime.value=arrivalTime;if(!node.open)node.showModal();load();}
  edit.onclick=open;$('[data-visit-close]').onclick=()=>node.close();
  summaryText.textContent='';
  return {open,get ready(){return ready;},get arrivalTime(){return arrivalTime;},get hours(){return selectedDay();}};
}
