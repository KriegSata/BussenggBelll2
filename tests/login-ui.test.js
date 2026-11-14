const { test } = require('node:test');
const assert = require('node:assert/strict');
const {createLoginUI} = require('../public/login');
function fixture({fetch=async()=>({ok:true,status:200,json:async()=>({ok:true})}),onSignedIn=async()=>true,reason}={}) {
 const nodes=new Map(),events=new Map(),intervals=new Map(),classes=new Set(),styles=new Map();
 let time=0,focusCount=0;
 function node(id){
  if(!nodes.has(id)) nodes.set(id,{value:'',textContent:'',type:id==='login-password'?'password':'text',hidden:true,disabled:false,attributes:new Map(),listeners:{},
   addEventListener(event,fn){this.listeners[event]=fn;},setAttribute(k,v){this.attributes.set(k,v);},removeAttribute(k){this.attributes.delete(k);},focus(){focusCount++;}
  });
  return nodes.get(id);
 }
 const form=node('login-form');form.querySelector=()=>node('spinner');form.reportValidity=()=>true;
 form.reset=()=>{node('login-username').value='';node('login-password').value='';};
 const viewport={height:844,offsetTop:0,addEventListener:(event,fn)=>events.set(`viewport:${event}`,fn)};
 const storage=new Map(reason?[['tong:login-notice',reason]]:[]);
 const window={innerHeight:844,visualViewport:viewport,getComputedStyle:()=>({zoom:'1'}),addEventListener:(event,fn)=>events.set(event,fn),setTimeout:fn=>fn(),setInterval:fn=>{intervals.set(1,fn);return 1;},clearInterval:key=>intervals.delete(key),sessionStorage:{getItem:k=>storage.get(k),removeItem:k=>storage.delete(k)}};
 const document={getElementById:node,documentElement:{style:{setProperty:(k,v)=>styles.set(k,v)}},body:{classList:{toggle:(k,on)=>on?classes.add(k):classes.delete(k)}},activeElement:null};
 const ui=createLoginUI({document,window,fetch,onSignedIn,now:()=>time});
 node('login-username').value=' owner ';node('login-password').value='test-password';
 return {node,ui,form,window,document,viewport,styles,classes,storage,events,submit:()=>form.listeners.submit({preventDefault(){}}),advance:ms=>{time+=ms;for(const fn of intervals.values())fn();},focusCount:()=>focusCount};
}
test('password toggle has accessible state and Caps Lock warning follows key events',()=>{
 const ui=fixture(),toggle=ui.node('login-password-toggle'),password=ui.node('login-password');
 toggle.listeners.click();assert.equal(password.type,'text');assert.equal(toggle.attributes.get('aria-pressed'),'true');assert.equal(toggle.attributes.get('aria-label'),'Hide password');
 toggle.listeners.click();assert.equal(password.type,'password');
 ui.events.get('keydown')({getModifierState:()=>true});assert.equal(ui.node('login-caps-lock').hidden,false);
 ui.events.get('keyup')({getModifierState:()=>false});assert.equal(ui.node('login-caps-lock').hidden,true);
});
test('duplicate submissions are prevented and busy controls recover after success',async()=>{
 let resolve,calls=0,body;
 const ui=fixture({fetch:async(_url,options)=>{calls++;body=JSON.parse(options.body);return new Promise(r=>resolve=r);}});
 const pending=ui.submit();await ui.submit();assert.equal(calls,1);
 assert.equal(ui.node('login-submit-label').textContent,'Signing in…');assert.equal(ui.node('login-submit').disabled,true);assert.equal(ui.form.attributes.get('aria-busy'),'true');
 assert.deepEqual(body,{username:'owner',password:'test-password'});
 resolve({ok:true,status:200,json:async()=>({ok:true})});await pending;
 assert.equal(ui.node('login-submit').disabled,false);assert.equal(ui.node('login-password').value,'');assert.equal(ui.form.attributes.get('aria-busy'),'false');
});
test('credential errors are linked to fields without identifying which credential failed',async()=>{
 const ui=fixture({fetch:async()=>({ok:false,status:401,json:async()=>({error:'secret details'})})});
 await ui.submit();assert.match(ui.node('login-error').textContent,/Incorrect username or password/);assert.equal(ui.node('login-password').attributes.get('aria-invalid'),'true');assert.equal(ui.focusCount(),1);
 assert.equal(ui.node('login-password').value,'test-password');
 ui.node('login-password').listeners.input();assert.equal(ui.node('login-error').hidden,true);
});
test('network failures and workspace load failures have distinct recovery messages',async()=>{
 const offline=fixture({fetch:async()=>{throw new Error('raw network error');}});await offline.submit();assert.match(offline.node('login-error').textContent,/Check your connection/);assert.equal(offline.node('login-submit').disabled,false);
 const broken=fixture({onSignedIn:async()=>{throw new Error('raw bootstrap error');}});await broken.submit();assert.match(broken.node('login-error').textContent,/workspace could not load/);
});
test('rate-limit countdown respects Retry-After and blocks retries until it expires',async()=>{
 let calls=0;const ui=fixture({fetch:async()=>{calls++;return {ok:false,status:429,headers:{get:()=> '5'},json:async()=>({})};}});
 await ui.submit();assert.equal(ui.node('login-submit-label').textContent,'Try again in 0:05');await ui.submit();assert.equal(calls,1);
 ui.advance(5000);assert.equal(ui.node('login-submit').disabled,false);assert.equal(ui.node('login-submit-label').textContent,'Log in');assert.match(ui.node('login-notice').textContent,/try signing in/);
});
test('keyboard viewport fits the screen and session notices are read once',()=>{
 const ui=fixture({reason:'expired'});assert.match(ui.node('login-notice').textContent,/Your session ended/);assert.equal(ui.storage.size,0);
 ui.document.activeElement=ui.node('login-password');ui.viewport.height=360;ui.viewport.offsetTop=42;ui.form.listeners.focusin();
 assert.equal(ui.styles.get('--login-viewport-height'),'360px');assert.equal(ui.styles.get('--login-viewport-top'),'42px');assert.equal(ui.classes.has('login-keyboard-open'),true);
 ui.viewport.height=844;ui.document.activeElement=null;ui.form.listeners.focusout();assert.equal(ui.classes.has('login-keyboard-open'),false);
});

test('Caps Lock is detected before password focus and remains visible between fields',()=>{
 const ui=fixture(),warning=ui.node('login-caps-lock');
 assert.equal(ui.document.activeElement,null);
 ui.events.get('keydown')({getModifierState:key=>key==='CapsLock'});
 assert.equal(warning.hidden,false);
 ui.document.activeElement=ui.node('login-username');
 ui.events.get('keyup')({getModifierState:()=>true});
 assert.equal(warning.hidden,false);
 ui.events.get('pointerdown')({});
 assert.equal(warning.hidden,false);
 ui.document.activeElement=ui.node('login-password');
 ui.form.listeners.focusin();
 assert.equal(warning.hidden,false);
 ui.events.get('keyup')({getModifierState:()=>false});
 assert.equal(warning.hidden,true);
 ui.events.get('pointerdown')({getModifierState:()=>true});
 assert.equal(warning.hidden,false);
});
