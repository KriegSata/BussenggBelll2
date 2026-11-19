function createBookingSchedule({root,api,state}) {
  root.innerHTML=`<div class="card"><div class="section-heading"><h3>Booking settings</h3><button type="button" class="secondary" data-schedule-reload>Reload settings</button></div><p>Manage operating dates, service hours, and down payments for new bookings.</p><p data-schedule-status role="status" aria-live="polite"></p><form hidden><fieldset><legend>Down payment</legend><label>Required percentage (%)<input name="depositPercentage" type="number" min="0" max="100" step="1" required></label><p>Applies to parties of 4 or more. Set to 0 for no down payment. Existing bookings keep their original deposit.</p></fieldset><fieldset><legend>Weekly operating hours</legend><div data-schedule-week class="booking-schedule-week"></div></fieldset><fieldset><legend>Closed dates</legend><p>Close both services on a specific date.</p><div data-closed-dates></div><button type="button" class="secondary" data-add-closed>Add closed date</button></fieldset><fieldset><legend>Annual closures</legend><p>These dates repeat every year. The year in the date field is ignored.</p><div data-annual-dates></div><button type="button" class="secondary" data-add-annual>Add annual closure</button></fieldset><p data-schedule-error class="form-error hidden" role="alert"></p><button type="submit" class="primary">Save booking settings</button></form></div>`;
  const $=s=>root.querySelector(s),form=$('form');let revision,version=0,busy=false;
  const allowed=()=>['OWNER','MANAGER'].includes(state.user?.role);
  const names=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  function error(message){$('[data-schedule-error]').textContent=message;$('[data-schedule-error]').classList.toggle('hidden',!message);}
  function addDate(container,value,annual){
    const row=document.createElement('div');row.className='booking-schedule-date';
    const label=document.createElement('label');label.textContent=annual?'Annual closed date':'Closed date';
    const input=document.createElement('input');input.type='date';input.required=true;input.value=value?(annual?'2000-'+value:value):'';label.append(input);
    const remove=document.createElement('button');remove.type='button';remove.className='secondary';remove.textContent='Remove';remove.onclick=()=>row.remove();row.append(label,remove);container.append(row);
  }
  function toggleService(fieldset){const checkbox=fieldset.querySelector('[type="checkbox"]');fieldset.querySelectorAll('[type="time"]').forEach(input=>{input.disabled=!checkbox.checked;input.required=checkbox.checked;});}
  function render(config){
    revision=config.revision;form.elements.depositPercentage.value=config.depositPercentage??50;$('[data-schedule-week]').innerHTML=names.map((name,day)=>`<section class="booking-schedule-day"><h4>${name}</h4>${['LUNCH','DINNER'].map(service=>`<fieldset data-day="${day}" data-service="${service}"><legend>${service==='LUNCH'?'Lunch':'Dinner'}</legend><label class="booking-schedule-open"><input type="checkbox" ${config.weekly[day]?.[service]?'checked':''}>Open</label><div class="form-grid"><label>From<input type="time" name="start" step="60"></label><label>Until<input type="time" name="end" step="60"></label></div></fieldset>`).join('')}</section>`).join('');
    root.querySelectorAll('[data-service]').forEach(fieldset=>{const hours=config.weekly[fieldset.dataset.day]?.[fieldset.dataset.service];fieldset.querySelector('[name="start"]').value=hours?.start||(fieldset.dataset.service==='LUNCH'?'11:00':'17:00');fieldset.querySelector('[name="end"]').value=hours?.end||(fieldset.dataset.service==='LUNCH'?'14:00':'21:00');toggleService(fieldset);fieldset.querySelector('[type="checkbox"]').onchange=()=>toggleService(fieldset);});
    $('[data-closed-dates]').replaceChildren();$('[data-annual-dates]').replaceChildren();
    config.closedDates.forEach(value=>addDate($('[data-closed-dates]'),value,false));config.annualClosedDates.forEach(value=>addDate($('[data-annual-dates]'),value,true));form.hidden=false;
  }
  async function load(){if(!allowed()||busy)return;const current=++version,user=state.user.id;form.hidden=true;error('');$('[data-schedule-status]').textContent='Loading settings…';try{const config=await api('/api/booking-schedule');if(current!==version||state.user?.id!==user)return;render(config);$('[data-schedule-status]').textContent='';}catch(err){if(current===version)$('[data-schedule-status]').textContent=err.message;}}
  $('[data-schedule-reload]').onclick=load;$('[data-add-closed]').onclick=()=>addDate($('[data-closed-dates]'),'',false);$('[data-add-annual]').onclick=()=>addDate($('[data-annual-dates]'),'',true);
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(!allowed()||busy||!form.reportValidity())return;
    const weekly=Object.fromEntries(names.map((_,day)=>[day,{LUNCH:null,DINNER:null}]));
    root.querySelectorAll('[data-service]').forEach(fieldset=>{if(fieldset.querySelector('[type="checkbox"]').checked)weekly[fieldset.dataset.day][fieldset.dataset.service]={start:fieldset.querySelector('[name="start"]').value,end:fieldset.querySelector('[name="end"]').value};});
    const dates=selector=>[...$(selector).querySelectorAll('input')].map(input=>input.value);
    const body={revision,depositPercentage:Number(form.elements.depositPercentage.value),weekly,closedDates:dates('[data-closed-dates]'),annualClosedDates:dates('[data-annual-dates]').map(value=>value.slice(5))};
    const current=version,user=state.user.id;busy=true;state.busy=true;error('');root.querySelectorAll('button,input').forEach(el=>el.disabled=true);
    try{const config=await api('/api/booking-schedule',{method:'POST',body:JSON.stringify(body)});if(current!==version||state.user?.id!==user)return;render(config);$('[data-schedule-status]').textContent='Booking settings saved. New bookings now use these dates, hours, and down-payment settings.';}
    catch(err){if(current===version)error(err.message);}
    finally{busy=false;state.busy=false;root.querySelectorAll('button,input').forEach(el=>el.disabled=false);root.querySelectorAll('[data-service]').forEach(toggleService);}
  });
  return {load,reset(){version++;form.hidden=true;revision=null;$('[data-schedule-status]').textContent='';error('');}};
}
