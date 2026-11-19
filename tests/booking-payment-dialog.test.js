const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../public/booking-payments.js'),'utf8');

function harness(saved=[]) {
  const nodes=[],storage=new Map([['tong:booking-holds',JSON.stringify(saved)]]);
  function element(tag){
    const children=new Map();
    const el={tag,hidden:false,open:false,textContent:'',elements:{amount:{}},classList:{toggle(){}},
      setAttribute(){},append(){},replaceChildren(){},reset(){},focus(){},
      showModal(){this.open=true;},close(){this.open=false;},
      addEventListener(name,fn){this[name]=fn;},
      querySelector(selector){if(!children.has(selector))children.set(selector,element(selector));return children.get(selector);}};
    return el;
  }
  let resolveRequest;const requests=[];
  const context={document:{createElement:element},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},setInterval(){},Date};
  vm.createContext(context);vm.runInContext(source,context);
  const payment=context.createGuestBookingPayment({root:{append(...els){nodes.push(...els);}},request:()=>new Promise(resolve=>{resolveRequest=resolve;requests.push(resolve);}),staff:false,active:()=>true});
  const response={paymentState:'AWAITING',status:'BOOKED',guests:4,pricePerGuest:549,total:2196,downPayment:1098,expiresAt:new Date(Date.now()+1800000).toISOString(),serverTime:new Date().toISOString()};
  return {payment,nodes,storage,respond:(overrides={},index)=>{(index===undefined?resolveRequest:requests[index])({...response,...overrides});}};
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
  h.respond({paymentState:'NONE',guests:2});await pending;
  assert.equal(dialog.querySelector('form').hidden,true);
  assert.equal(dialog.querySelector('[data-hold-price]').textContent,'No deposit required');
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
