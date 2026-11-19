const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const context={};vm.createContext(context);vm.runInContext(fs.readFileSync(require.resolve('../public/booking-visit.js'),'utf8'),context);
const calendars={LUNCH:{days:[{date:'2026-11-19',open:true,start:'11:00',end:'14:00'}]},DINNER:{days:[{date:'2026-11-19',open:true,start:'17:00',end:'21:00'}]}};
test('arrival time identifies lunch or dinner including service boundaries',()=>{
  for(const time of ['11:00','12:30','14:00'])assert.equal(context.bookingServiceForTime(time,calendars,'2026-11-19'),'LUNCH');
  for(const time of ['17:00','18:30','21:00'])assert.equal(context.bookingServiceForTime(time,calendars,'2026-11-19'),'DINNER');
  for(const time of ['','10:59','14:01','16:59','21:01','25:00'])assert.equal(context.bookingServiceForTime(time,calendars,'2026-11-19'),'');
});
test('automatic service follows admin-edited hours and closures',()=>{
  const changed=structuredClone(calendars);changed.LUNCH.days[0].start='12:00';changed.DINNER.days[0].open=false;
  assert.equal(context.bookingServiceForTime('11:30',changed,'2026-11-19'),'');
  assert.equal(context.bookingServiceForTime('12:30',changed,'2026-11-19'),'LUNCH');
  assert.equal(context.bookingServiceForTime('18:00',changed,'2026-11-19'),'');
});
test('arrival validation compares the full Manila date and time, not just the clock time',()=>{
  const now=new Date('2026-11-19T19:30:00+08:00');
  assert.equal(context.bookingArrivalIsPast('2026-11-20','11:00',now),false);
  assert.equal(context.bookingArrivalIsPast('2026-11-20','17:00',now),false);
  assert.equal(context.bookingArrivalIsPast('2026-11-19','12:30',now),true);
  assert.equal(context.bookingArrivalIsPast('2026-11-19','20:00',now),false);
  assert.equal(context.bookingArrivalIsPast('2026-11-19','19:30',now),true);
  assert.equal(context.bookingArrivalIsPast('2026-11-20','11:00',new Date('2026-11-19T23:59:00+08:00')),false);
});
test('time picker offers only operating times and starts at 11 AM',()=>{
  const options=context.bookingArrivalOptions(calendars,'2026-11-19',new Date('2026-11-18T18:00:00+08:00'));
  assert.equal(options[0].value,'11:00');
  const values=options.map(option=>option.value);
  for(const value of ['11:00','12:07','14:00','17:00','21:00'])assert.ok(values.includes(value));
  for(const value of ['10:59','14:01','15:00','16:59','21:01'])assert.ok(!values.includes(value));
});
test('picker hides past times today but keeps earlier clock times tomorrow and honors admin closures',()=>{
  const now=new Date('2026-11-19T19:30:00+08:00');
  assert.equal(context.bookingArrivalOptions(calendars,'2026-11-19',now)[0].value,'19:31');
  const tomorrow=structuredClone(calendars);Object.values(tomorrow).forEach(calendar=>calendar.days[0].date='2026-11-20');
  assert.equal(context.bookingArrivalOptions(tomorrow,'2026-11-20',now)[0].value,'11:00');
  tomorrow.LUNCH.days[0].open=false;
  assert.equal(context.bookingArrivalOptions(tomorrow,'2026-11-20',now)[0].value,'17:00');
});
