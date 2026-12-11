const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../public/booking-payments.js'),'utf8');

function harness(saved=[],confirm=true,hooks={}) {
  const nodes=[],storage=new Map([['tong:booking-holds',JSON.stringify(saved)]]);
  function element(tag){
    const children=new Map();
    const el={tag,hidden:false,open:false,textContent:'',elements:{amount:{},paymentMethod:{value:""},paymentReference:{value:""}},classList:{toggle(){}},
      setAttribute(){},append(){},replaceChildren(){},reset(){},focus(){},
      showModal(){this.open=true;},close(){this.open=false;},
      addEventListener(name,fn){this[name]=fn;},
      querySelector(selector){if(!children.has(selector))children.set(selector,element(selector));return children.get(selector);}};
    return el;
  }
  let resolveRequest;const requests=[],rejections=[],calls=[];
  const context={window:{confirm:()=>confirm},document:{createElement:element},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},setInterval(){},Date};
  vm.createContext(context);vm.runInContext(source,context);
  const payment=context.createGuestBookingPayment({root:{append(...els){nodes.push(...els);}},request:(path,options)=>new Promise((resolve,reject)=>{calls.push({path,options});resolveRequest=resolve;requests.push(resolve);rejections.push(reject);}),staff:false,active:()=>true,...hooks});
  const response={paymentState:'AWAITING',status:'BOOKED',guests:4,pricePerGuest:549,total:2196,downPayment:1098,expiresAt:new Date(Date.now()+1800000).toISOString(),serverTime:new Date().toISOString()};
  return {payment,nodes,storage,calls,reject:(status,message='Booking not found.')=>rejections.at(-1)(Object.assign(new Error(message),{status})),respond:(overrides={},index)=>{(index===undefined?resolveRequest:requests[index])({...response,...overrides});}};
}

test('payment dialog opens before status finishes and can be reopened after closing',async()=>{
  const h=harness(),[launcher,dialog]=h.nodes;
  const pending=h.payment.show({key:'private-key',reference:'TB-test'});
  assert.equal(dialog.tag,'dialog');
  assert.equal(dialog.open,true);
  assert.equal(dialog.querySelector('form').hidden,true);
  h.respond();await pending;
  assert.equal(dialog.querySelector('form').hidden,false);
  assert.equal(dialog.querySelector('form').elements.amount.min,1098);
  assert.match(dialog.innerHTML,/name="paymentReference"/);
  dialog.querySelector('[data-payment-close]').onclick();assert.equal(dialog.open,false);
  launcher.querySelector('button').onclick();assert.equal(dialog.open,true);
  h.respond();await new Promise(setImmediate);
  h.payment.reset();assert.equal(dialog.open,false);assert.equal(launcher.hidden,true);
});

test('refresh resumes the saved booking in the payment dialog',async()=>{
  const h=harness([{key:'private-key',reference:'TB-test'}]);
  h.payment.resume();assert.equal(h.nodes[1].open,true);
  h.respond();await new Promise(setImmediate);
  assert.equal(h.nodes[1].querySelector('form').hidden,false);
});

test('multiple bookings including small parties are retained without opening a payment form',async()=>{
  const h=harness(),[launcher,dialog]=h.nodes;
  h.payment.remember({key:'first-key',reference:'TB-first'});
  h.payment.remember({key:'second-key',reference:'TB-second'});
  h.payment.remember({key:'first-key',reference:'TB-first'});
  assert.equal(dialog.open,false);
  assert.equal(launcher.hidden,false);
  assert.equal(JSON.parse(h.storage.get('tong:booking-holds')).length,2);
  assert.match(launcher.querySelector('button').textContent,/2/);
  const pending=h.payment.show({key:'first-key',reference:'TB-first'});
  h.respond({paymentState:'SUBMITTED',guests:2,downPayment:0,paymentMethod:'CARD'});await pending;
  assert.equal(dialog.querySelector('form').hidden,true);
  assert.equal(dialog.querySelector('[data-hold-price]').textContent,'No deposit required');
  assert.match(dialog.querySelector('[data-hold-message]').textContent,/awaits Accounting approval/);
  assert.equal(dialog.querySelector('[data-hold-method]').textContent,'Payment method: Card');
});

test('switching bookings clears stale details and ignores the previous response',async()=>{
  const h=harness(),dialog=h.nodes[1];
  const first=h.payment.show({key:'first-key',reference:'TB-first'});
  const second=h.payment.show({key:'second-key',reference:'TB-second'});
  assert.equal(dialog.querySelector('[data-hold-price]').textContent,'—');
  h.respond({guests:8,downPayment:2196},1);await second;
  h.respond({guests:4,downPayment:1098},0);await first;
  assert.match(dialog.querySelector('[data-hold-breakdown]').textContent,/8 guests/);
});
test('missing saved booking hides payment panels and preserves the reference for recovery',async()=>{
  const h=harness(),dialog=h.nodes[1];
  const pending=h.payment.show({key:'old-key',reference:'TB-missing'});
  assert.equal(dialog.querySelector('.booking-payment-summary').hidden,true);
  h.reject(404);await pending;
  assert.equal(dialog.querySelector('.booking-payment-summary').hidden,true);
  assert.equal(dialog.querySelector('form').hidden,true);
  assert.equal(dialog.querySelector('[data-hold-unavailable]').hidden,false);
  assert.equal(dialog.querySelector('[data-hold-message]').hidden,true);
  assert.equal(dialog.querySelector('[data-hold-error]').textContent,'');
  assert.equal(JSON.parse(h.storage.get('tong:booking-holds'))[0].reference,'TB-missing');
  const retry=dialog.querySelector('[data-hold-refresh]').onclick();h.respond();await retry;
  assert.equal(dialog.querySelector('.booking-payment-summary').hidden,false);
  assert.equal(dialog.querySelector('[data-hold-unavailable]').hidden,true);
});
test('network failure hides stale payment amounts and allows retry without losing access',async()=>{
  const h=harness(),dialog=h.nodes[1];
  const pending=h.payment.show({key:'key',reference:'TB-valid'});h.respond();await pending;
  const refresh=dialog.querySelector('[data-hold-refresh]').onclick();h.reject(500,'Connection interrupted.');await refresh;
  assert.equal(dialog.querySelector('.booking-payment-summary').hidden,true);
  assert.equal(dialog.querySelector('[data-hold-unavailable]').hidden,true);
  assert.equal(dialog.querySelector('[data-hold-error]').textContent,'Connection interrupted.');
});
test('removing the last saved booking clears browser storage and ignores late status responses',async()=>{
  const h=harness(),[launcher,dialog]=h.nodes;
  const pending=h.payment.show({key:'private-key',reference:'TB-test'});
  await dialog.querySelector('[data-hold-remove]').onclick();
  assert.deepEqual(JSON.parse(h.storage.get('tong:booking-holds')),[]);
  assert.equal(dialog.open,false);assert.equal(launcher.hidden,true);
  h.respond();await pending;
  assert.equal(dialog.querySelector('.booking-payment-summary').hidden,true);
});
test('removing one saved booking preserves the other references and opens the next booking',async()=>{
  const h=harness([{key:'first-key',reference:'TB-first'},{key:'second-key',reference:'TB-second'}]);
  h.payment.resume(false);
  const removal=h.nodes[1].querySelector('[data-hold-remove]').onclick();
  assert.deepEqual(JSON.parse(h.storage.get('tong:booking-holds')),[{key:'first-key',reference:'TB-first'}]);
  h.respond();await removal;
  assert.equal(h.nodes[1].open,true);assert.equal(h.nodes[0].hidden,false);
});
test('declining removal preserves the saved booking',async()=>{
  const saved=[{key:'private-key',reference:'TB-test'}],h=harness(saved,false);
  h.payment.resume(false);await h.nodes[1].querySelector('[data-hold-remove]').onclick();
  assert.deepEqual(JSON.parse(h.storage.get('tong:booking-holds')),saved);
});
test('post-booking details report status updates and provide Done after payment submission',async()=>{
  const states=[],h=harness([],true,{onStatus:booking=>states.push(booking.paymentState)}),dialog=h.nodes[1];
  const pending=h.payment.show({key:'key',reference:'TB-test'});h.respond();await pending;
  assert.equal(dialog.querySelector('[data-hold-done]').hidden,true);
  const refresh=dialog.querySelector('[data-hold-refresh]').onclick();h.respond({paymentState:'SUBMITTED'});await refresh;
  assert.equal(dialog.querySelector('[data-hold-done]').hidden,false);
  assert.equal(dialog.querySelector('[data-payment-title]').textContent,'Booking details');
  assert.deepEqual(states,['AWAITING','SUBMITTED']);
  dialog.querySelector('[data-hold-done]').onclick();assert.equal(dialog.open,false);
});

for(const method of ['GCASH','CARD','GIFT_COUPON'])test(`guest can choose ${method} and submit it for Accounting review`,async()=>{
  const h=harness(),dialog=h.nodes[1],form=dialog.querySelector('form');
  const opening=h.payment.show({key:'private-key',reference:'TB-method'});
  h.respond({paymentMethod:'GCASH'});await opening;
  form.elements.paymentMethod.value=method;
  form.elements.paymentReference.value='receipt-123';form.elements.amount.value='1098';
  // Refreshing status must preserve the guest's choice.
  dialog.querySelector('[data-hold-refresh]').onclick();
  h.respond({paymentMethod:'GCASH'});await new Promise(setImmediate);
  assert.equal(form.elements.paymentMethod.value,method);
  const submitting=form.submit({preventDefault(){}});
  const sent=JSON.parse(h.calls.at(-1).options.body);
  assert.equal(h.calls.at(-1).path,'/api/public/booking-payment/submit');
  assert.equal(sent.paymentMethod,method);
  h.respond({paymentState:'SUBMITTED',paymentMethod:method});await submitting;
  assert.equal(form.hidden,true);
  assert.match(dialog.querySelector('[data-hold-message]').textContent,/awaits Accounting approval/);
});
