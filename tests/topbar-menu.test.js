const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createTopbarMenu}=require('../public/topbar-menu');
function fixture(){
 const nodes=new Map(),events=new Map();let busy=false;
 function node(id){if(!nodes.has(id))nodes.set(id,{hidden:true,textContent:'',attributes:new Map(),listeners:{},focusCount:0,addEventListener(event,fn){this.listeners[event]=fn;},setAttribute(k,v){this.attributes.set(k,v);},focus(){this.focusCount++;}});return nodes.get(id);}
 const actions=['people','override','backup'].map(task=>({...node(task),dataset:{task}}));
 const root=node('station-menu'),toggle=node('station-menu-toggle'),panel=node('station-menu-panel');
 root.contains=target=>[root,toggle,panel,...actions].includes(target);
 panel.querySelectorAll=()=>actions;
 const document={getElementById:node,addEventListener:(event,fn)=>events.set(event,fn)};
 const menu=createTopbarMenu({document,isBusy:()=>busy});
 return {node,events,actions,menu,toggle,panel,setBusy:value=>{busy=value;},open:()=>toggle.listeners.click()};
}
test('menu toggles on click; Escape, outside click and focus dismiss it accessibly',()=>{
 const ui=fixture();ui.open();assert.equal(ui.panel.hidden,false);assert.equal(ui.toggle.attributes.get('aria-expanded'),'true');
 let prevented=false;ui.events.get('keydown')({key:'Escape',preventDefault(){prevented=true;}});
 assert.equal(prevented,true);assert.equal(ui.panel.hidden,true);assert.equal(ui.toggle.focusCount,1);
 ui.open();ui.events.get('click')({target:ui.panel});assert.equal(ui.panel.hidden,false);
 ui.events.get('click')({target:{}});assert.equal(ui.panel.hidden,true);
 ui.open();ui.events.get('focusin')({target:{}});assert.equal(ui.panel.hidden,true);
});
test('only Owner and Manager see management links and account text uses safe text content',()=>{
 const ui=fixture();
 for(const role of ['OWNER','MANAGER','ACCOUNTANT','KITCHEN','WAITER','ONLINE_MARKETING']){
  ui.menu.setUser({name:'<example>',id:'USR-1',role});
  const hidden=!['OWNER','MANAGER'].includes(role);
  assert.equal(ui.node('menu-user-name').textContent,'<example>');
  assert.equal(ui.node('station-menu-management').hidden,hidden);
  for(const action of ui.actions)assert.equal(action.hidden,hidden);
 }
});
test('selecting a management action closes menu and focuses workspace unless a save is in progress',()=>{
 const ui=fixture();ui.menu.setUser({name:'Owner',id:'USR-1',role:'OWNER'});ui.open();
 const event={target:{closest:()=>ui.actions[0]}};
 ui.setBusy(true);ui.panel.listeners.click(event);assert.equal(ui.panel.hidden,false);
 ui.setBusy(false);ui.panel.listeners.click(event);assert.equal(ui.panel.hidden,true);assert.equal(ui.node('task-title').focusCount,1);
});
test('management actions occur once in the topbar and are removed from the task tabs',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
 const header=html.slice(html.indexOf('<header'),html.indexOf('</header>'));
 const tabs=html.slice(html.indexOf('<nav class="tabs"'),html.indexOf('</nav>',html.indexOf('<nav class="tabs"')));
 for(const task of ['people','override','backup']){
  assert.equal((html.match(new RegExp(`data-task="${task}"`,'g'))||[]).length,1);
  assert.ok(header.includes(`data-task="${task}"`));assert.ok(!tabs.includes(`data-task="${task}"`));
 }
});
