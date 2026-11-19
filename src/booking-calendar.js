const fs = require('node:fs');
const path = require('node:path');
const schedulePath = path.join(__dirname, '../config/booking-schedule.json');
const fail = message => { throw Object.assign(new Error(message), {status:400}); };
function defaults() { return JSON.parse(fs.readFileSync(schedulePath, 'utf8')); }
async function install(db) {
  await db.exec('CREATE TABLE IF NOT EXISTS booking_settings (id INTEGER PRIMARY KEY CHECK(id=1), config JSONB NOT NULL, revision INTEGER NOT NULL DEFAULT 0)');
  await db.prepare('INSERT INTO booking_settings(id,config) VALUES (1,?::jsonb) ON CONFLICT DO NOTHING').run(JSON.stringify(defaults()));
}
async function schedule(db) { const row=await db.prepare('SELECT config,revision FROM booking_settings WHERE id=1').get();return {depositPercentage:50,...row.config,revision:row.revision}; }
function operating(date, service, config = defaults()) {
  if ((config.closedDates||[]).includes(date) || (config.annualClosedDates||[]).includes(date.slice(5))) return {open:false, label:'Closed'};
  if (!config.configured) return {open:null, label:'Hours unconfirmed'};
  const hours = config.weekly[new Date(date+'T00:00:00Z').getUTCDay()]?.[service];
  return hours ? {open:true, label:'Open', start:hours.start, end:hours.end} : {open:false, label:'Closed'};
}
async function validateVisit(db,date, service, time, now=new Date()) {
  const day = operating(date, service,await schedule(db));
  if (day.open === false) fail('The restaurant is closed for this service on your selected date. Choose another date or service.');
  if (day.start && (time < day.start || time > day.end)) fail(`Choose an arrival time between ${day.start} and ${day.end} for this service.`);
  if(require('../public/booking-visit').bookingArrivalIsPast(date,time,now))fail('That arrival time has passed. Choose a later time or a future date.');
}
function level(reserved, capacity) {
  const ratio = capacity ? reserved / capacity : 1;
  return ratio >= .75 ? 'HIGH' : ratio >= .4 ? 'MEDIUM' : 'LOW';
}
async function calendar(db, month, service) {
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || Number(month.slice(0,4)) < 2000 || Number(month.slice(0,4)) > 2199) fail('Choose a valid calendar month.');
  if (!['LUNCH','DINNER'].includes(service)) fail('Choose lunch or dinner.');
  await require('./booking-payment').expire(db);
  const start = month+'-01', end = new Date(start+'T00:00:00Z');
  end.setUTCMonth(end.getUTCMonth()+1);
  const next = end.toISOString().slice(0,10);
  const {capacity} = await db.prepare('SELECT COALESCE(SUM(capacity),0)::integer AS capacity FROM dining_tables').get();
  const rows = await db.prepare(`SELECT service_date, SUM(reserved_seats)::integer AS reserved
    FROM table_bookings WHERE service_date>=?::date AND service_date<?::date AND service=? AND status IN ('BOOKED','SEATED')
    GROUP BY service_date`).all(start,next,service);
  const config = await schedule(db), days=[];
  for (let date=new Date(start+'T00:00:00Z');date<end;date.setUTCDate(date.getUTCDate()+1)) {
    const value=date.toISOString().slice(0,10), reserved=rows.find(row=>row.service_date===value)?.reserved||0;
    days.push({date:value,...operating(value,service,config),capacity,reserved,remaining:Math.max(0,capacity-reserved),level:level(reserved,capacity)});
  }
  return {month,service,configured:config.configured,days};
}
function validateConfig(body) {
  if(!body||!Number.isSafeInteger(body.revision)||body.revision<0)fail('Reload the schedule before saving.');
  const depositPercentage=body.depositPercentage??50;
  if(!Number.isInteger(depositPercentage)||depositPercentage<0||depositPercentage>100)fail('Enter a whole down-payment percentage from 0 to 100.');
  const weekly={};
  for(let day=0;day<7;day++) {
    if(!body.weekly?.[day]||typeof body.weekly[day]!=='object')fail('Set operating hours for each day.');
    weekly[day]={};
    for(const service of ['LUNCH','DINNER']) {
      const hours=body.weekly[day][service];if(hours==null)continue;
      if(!hours||!/^([01]\d|2[0-3]):[0-5]\d$/.test(hours.start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(hours.end)||hours.start>=hours.end)fail('Each open service needs valid starting and ending times on the same day.');
      weekly[day][service]={start:hours.start,end:hours.end};
    }
    if(weekly[day].LUNCH&&weekly[day].DINNER&&weekly[day].LUNCH.end>weekly[day].DINNER.start)fail('Lunch must end before dinner starts.');
  }
  function dates(values,annual){
    if(!Array.isArray(values)||values.length>366)fail('Use at most 366 closure dates.');
    return [...new Set(values.map(value=>{
      const full=annual?'2000-'+value:value;
      if(typeof value!=='string'||!(annual?/^\d{2}-\d{2}$/:/^\d{4}-\d{2}-\d{2}$/).test(value)||!Number.isFinite(Date.parse(full))||new Date(full).toISOString().slice(0,10)!==full)fail('Enter valid closure dates.');
      return value;
    }))].sort();
  }
  return {configured:true,depositPercentage,weekly,closedDates:dates(body.closedDates,false),annualClosedDates:dates(body.annualClosedDates,true)};
}
async function save(db,body) {
  const config=validateConfig(body);
  const row=await db.prepare('UPDATE booking_settings SET config=?::jsonb,revision=revision+1 WHERE id=1 AND revision=? RETURNING revision').get(JSON.stringify(config),body.revision);
  if(!row)throw Object.assign(new Error('Another admin changed this schedule. Reload it before saving again.'),{status:409});
  return {...config,revision:row.revision};
}
module.exports = {install,schedule,save,validateConfig,calendar,operating,validateVisit,level};
