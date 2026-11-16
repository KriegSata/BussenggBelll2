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
  let resolveRequest;
  const context={document:{createElement:element},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},setInterval(){},Date};
  vm.createContext(context);vm.runInContext(source,context);
  const payment=context.createGuestBookingPayment({root:{append(...els){nodes.push(...els);}},request:()=>new Promise(resolve=>{resolveRequest=resolve;}),staff:false,active:()=>true});
  const response={paymentState:'AWAITING',status:'BOOKED',guests:4,pricePerGuest:549,total:2196,downPayment:1098,expiresAt:new Date(Date.now()+1800000).toISOString(),serverTime:new Date().toISOString()};
  return {payment,nodes,storage,respond:()=>resolveRequest(response)};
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
