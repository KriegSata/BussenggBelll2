const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
const code = source.slice(source.indexOf('let feedbackTimer;'), source.indexOf('function formError('));
function harness() {
  let now=0, next=0;
  const timers=new Map(), nodes=new Map(), saved=new Map();
  const $=selector=>{if(!nodes.has(selector))nodes.set(selector,{hidden:true,classList:{toggle(){}},textContent:'',addEventListener(type,handler){this[type]=handler;}});return nodes.get(selector);};
  const state={user:{id:'accountant-1'}};
  const context=vm.createContext({$,state,store:{set:(key,value)=>saved.set(key,value)},setTimeout:(fn,delay)=>{timers.set(++next,{at:now+delay,fn});return next;},clearTimeout:id=>timers.delete(id)});
  vm.runInContext(code,context);
  return {$,state,saved,feedback:context.feedback,tick(ms){now+=ms;for(const [id,timer] of timers)if(timer.at<=now){timers.delete(id);timer.fn();}}};
}
for(const [kind,error,undo] of [['success',false,null],['error',true,null],['undo',false,{path:'/api/custody/1/undo',key:'test'}]]) {
  test(kind+' toast disappears at four seconds',()=>{
    const ui=harness();ui.feedback('Saved',error,undo);
    assert.equal(ui.$('#feedback').hidden,false);
    ui.tick(3999);assert.equal(ui.$('#feedback').hidden,false);
    ui.tick(1);assert.equal(ui.$('#feedback').hidden,true);
    if(undo)assert.equal(ui.saved.get('last-undo:accountant-1'),undo);
  });
}
test('a replacement toast gets its own four seconds',()=>{
  const ui=harness();ui.feedback('First');ui.tick(3000);ui.feedback('Second');
  ui.tick(1000);assert.equal(ui.$('#feedback').hidden,false);
  assert.equal(ui.$('#feedback-message').textContent,'Second');
  ui.tick(2999);assert.equal(ui.$('#feedback').hidden,false);
  ui.tick(1);assert.equal(ui.$('#feedback').hidden,true);
});

test('close button dismisses immediately and cancels the old timeout',()=>{
  const ui=harness();ui.feedback('First');ui.tick(1000);
  ui.$('#feedback-close').click();assert.equal(ui.$('#feedback').hidden,true);
  ui.feedback('Second');ui.tick(3000);assert.equal(ui.$('#feedback').hidden,false);
  ui.tick(1000);assert.equal(ui.$('#feedback').hidden,true);
});
test('mobile swipe dismisses in either horizontal direction',()=>{
  for(const endX of [20,180]) {
    const ui=harness();ui.feedback('Swipe');const toast=ui.$('#feedback');
    toast.pointerdown({pointerType:'touch',pointerId:1,clientX:100,clientY:100,target:{closest:()=>null}});
    toast.pointerup({pointerId:1,clientX:endX,clientY:110});assert.equal(toast.hidden,true);
  }
});
test('vertical scrolling, small gestures, button taps and cancelled swipes keep the toast',()=>{
  const ui=harness();ui.feedback('Keep');const toast=ui.$('#feedback');
  const down=(button=false)=>toast.pointerdown({pointerType:'touch',pointerId:1,clientX:100,clientY:100,target:{closest:()=>button?{}:null}});
  down();toast.pointerup({pointerId:1,clientX:110,clientY:200});assert.equal(toast.hidden,false);
  down();toast.pointerup({pointerId:1,clientX:120,clientY:100});assert.equal(toast.hidden,false);
  down(true);toast.pointerup({pointerId:1,clientX:200,clientY:100});assert.equal(toast.hidden,false);
  down();toast.pointercancel();toast.pointerup({pointerId:1,clientX:200,clientY:100});assert.equal(toast.hidden,false);
  down();ui.feedback('Replacement');toast.pointerup({pointerId:1,clientX:200,clientY:100});assert.equal(toast.hidden,false);
});
