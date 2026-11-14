const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const code = source.slice(source.indexOf('function activityStation('), source.indexOf('async function loadOverview('));

function harness() {
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { value: '', textContent: '', innerHTML: '', insertAdjacentHTML(_,markup) { this.innerHTML+=markup; }, addEventListener(event, handler) { this[event] = handler; } });
    return nodes.get(selector);
  };
  const receipts = [
    { id: 1, actor_id: 'alex-1', actor_name: '<Alex>', source_type: 'SERVICE_LOG', action: 'REFILL', service: 'LUNCH', created_at: '2026-10-20T12:00:00+08:00', reversible: true, reversed: true },
    { id: 2, actor_id: 'alex-2', actor_name: '<Alex>', source_type: 'SERVICE_LOG', action: 'REFILL', service: 'DINNER', created_at: '2026-10-20T18:00:00+08:00', reversible: true },
    { id: 3, actor_id: 'alex-1', actor_name: '<Alex>', source_type: 'BATCH', action: 'RAW_RELEASED_TO_COOK', service: 'LUNCH', created_at: '2026-10-20T11:00:00+08:00' },
    { id: 4, actor_id: 'accountant', actor_name: 'Accountant', source_type: 'DELIVERY', action: 'DELIVERY_RECEIVED', service: null, created_at: '2026-10-20T10:00:00+08:00' },
    { id: 5, actor_id: 'accountant', actor_name: 'Accountant', source_type: 'PAYMENT', action: 'PAYMENT_RELEASED', service: null, created_at: '2026-10-20T09:00:00+08:00' },
    { id: 6, actor_id: 'manager', actor_name: 'Manager', source_type: 'SERVICE_LOG', action: 'CORRECTION', service: 'LUNCH', correction_of: 1, created_at: '2026-10-20T13:00:00+08:00' }
  ].map(receipt => ({ station: 'Test station', kilos: 1, receipt_number: `RC-${receipt.id}`, source_reference: `REF-${receipt.id}`, ...receipt }));
  const context = vm.createContext({
    state: { user: { id: 'alex-2', role: 'WAITER' }, bootstrap: { users: [{ id: 'idle-person', name: 'No activity person' }] }, activityPeople: [{ id: 'idle-person', name: 'No activity person' }], activityReceipts: receipts },
    $: node, $$: () => [], kg: value => `${value} kg`,
    escapeHTML: value => String(value ?? '').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;'),
    api: async () => ({ receipts, people: [{ id: 'idle-person', name: 'No activity person' }] })
  });
  vm.runInContext(code, context);
  node('#activity-filter').reset = () => {
    for (const selector of ['#activity-from', '#activity-to', '#activity-station', '#activity-user-id', '#activity-action', '#activity-service']) node(selector).value = '';
  };
  vm.runInContext(source.slice(source.indexOf("$('#activity-filter').addEventListener"), source.indexOf("$('#reports-filter')?.addEventListener")), context);
  return { context, node, receipts };
}

test('activity filters combine person ID, action, service and inclusive time boundaries', () => {
  const ui = harness();
  ui.node('#activity-user-id').value = 'alex-1';
  ui.node('#activity-action').value = 'REFILL';
  ui.node('#activity-service').value = 'LUNCH';
  ui.node('#activity-from').value = '2026-10-20T12:00:00+08:00';
  ui.node('#activity-to').value = '2026-10-20T12:00:00+08:00';
  ui.node('#activity-filter').submit({ preventDefault() {} });
  assert.equal(ui.node('#activity-filter-status').textContent, '1 of 6 receipts shown.');
  const markup = ui.node('#activity').innerHTML;
  assert.ok(markup.includes('REF-1'));
  assert.ok(!markup.includes('REF-2'));
  assert.ok(markup.includes('&lt;Alex&gt;'));
  assert.ok(markup.includes('LUNCH'));
  assert.ok(markup.includes('Undone'));
  assert.ok(!markup.includes('data-undo="1"'));
});

test('user and action choices cover all loaded work and preserve filters across refresh', async () => {
  const ui = harness();
  ui.node('#activity-action').value = 'PAYMENT_RELEASED';
  await ui.context.loadActivity();
  assert.equal(ui.node('#activity-action').value, 'PAYMENT_RELEASED');
  assert.equal(ui.node('#activity-filter-status').textContent, '1 of 6 receipts shown.');
  for (const value of ['REFILL', 'RAW_RELEASED_TO_COOK', 'DELIVERY_RECEIVED', 'PAYMENT_RELEASED', 'CORRECTION']) assert.ok(ui.node('#activity-action').innerHTML.includes(`value="${value}"`));
  assert.ok(ui.node('#activity-user-id').innerHTML.includes('idle-person'));
  assert.ok(ui.node('#activity-user-id').innerHTML.includes('&lt;Alex&gt;'));
  assert.ok(ui.node('#activity-user-id').innerHTML.includes('alex-1 (&lt;Alex&gt;)'));
  assert.ok(ui.node('#activity-user-id').innerHTML.includes('alex-2 (&lt;Alex&gt;)'));
  assert.ok(ui.node('#activity-user-id').innerHTML.includes('value="alex-1">alex-1 (&lt;Alex&gt;)</option>'));
  assert.ok(!fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8').includes('id="activity-job"'));
  ui.context.state.activityReceipts = [];
  ui.context.populateActivityFilters();
  assert.ok(ui.node('#activity-action').innerHTML.includes('PAYMENT_RELEASED'));
  assert.equal(ui.node('#activity-action').value, 'PAYMENT_RELEASED');
});

test('clear restores all jobs and service filters exclude jobs without a service', () => {
  const ui = harness();
  ui.node('#activity-service').value = 'LUNCH';
  ui.context.renderActivity();
  assert.equal(ui.node('#activity-filter-status').textContent, '3 of 6 receipts shown.');
  assert.ok(!ui.node('#activity').innerHTML.includes('REF-4'));
  ui.node('#activity-user-id').value = 'nobody';
  ui.context.renderActivity();
  assert.match(ui.node('#activity').innerHTML, /No receipts match these filters/);
  ui.node('#clear-activity-filter').click();
  assert.equal(ui.node('#activity-filter-status').textContent, '6 of 6 receipts shown.');
  assert.ok(ui.node('#activity').innerHTML.includes('data-undo="2"'));
});

test('selecting a person limits actions to their history and clears incompatible selections', () => {
  const ui = harness();
  ui.node('#activity-action').value = 'RAW_RELEASED_TO_COOK';
  ui.node('#activity-user-id').value = 'accountant';
  ui.node('#activity-user-id').change();
  assert.equal(ui.node('#activity-action').value, '');
  assert.ok(ui.node('#activity-action').innerHTML.includes('PAYMENT_RELEASED'));
  assert.ok(ui.node('#activity-action').innerHTML.includes('DELIVERY_RECEIVED'));
  assert.ok(!ui.node('#activity-action').innerHTML.includes('RAW_RELEASED_TO_COOK'));
  assert.ok(!ui.node('#activity-action').innerHTML.includes('REFILL'));
  assert.equal(ui.node('#activity-filter-status').textContent, '2 of 6 receipts shown.');
  ui.node('#activity-action').value = 'PAYMENT_RELEASED';
  ui.context.populateActivityFilters();
  assert.equal(ui.node('#activity-action').value, 'PAYMENT_RELEASED');
  ui.node('#activity-user-id').value = 'alex-1';
  ui.node('#activity-user-id').change();
  assert.equal(ui.node('#activity-action').value, '');
  assert.ok(ui.node('#activity-action').innerHTML.includes('RAW_RELEASED_TO_COOK'));
  assert.ok(!ui.node('#activity-action').innerHTML.includes('PAYMENT_RELEASED'));
  assert.ok(!ui.node('#activity-action').innerHTML.includes('DELIVERY_RECEIVED'));
  ui.node('#clear-activity-filter').click();
  for (const action of ['REFILL', 'PAYMENT_RELEASED', 'RAW_RELEASED_TO_COOK']) assert.ok(ui.node('#activity-action').innerHTML.includes(action));
});

test('people without recent activity get no unrelated actions, and All users restores choices', () => {
  const ui = harness();
  ui.node('#activity-user-id').value = 'idle-person';
  ui.node('#activity-user-id').change();
  assert.equal(ui.node('#activity-action').innerHTML, '<option value="">All actions</option>');
  assert.match(ui.node('#activity').innerHTML, /No receipts match/);
  ui.node('#activity-user-id').value = '';
  ui.node('#activity-user-id').change();
  assert.ok(ui.node('#activity-action').innerHTML.includes('PAYMENT_RELEASED'));
  assert.equal(ui.node('#activity-filter-status').textContent, '6 of 6 receipts shown.');
});

test('UserID selects an individual while Station is a separate control', () => {
  const ui = harness();
  ui.context.populateActivityFilters();
  ui.node('#activity-user-id').value = 'accountant';
  ui.node('#activity-user-id').change();
  assert.equal(ui.node('#activity-user-id').value, 'accountant');
  assert.ok(!ui.node('#activity-action').innerHTML.includes('RAW_RELEASED_TO_COOK'));
  assert.equal(ui.node('#activity-filter-status').textContent, '2 of 6 receipts shown.');
  ui.node('#activity-user-id').value = 'alex-1';
  ui.node('#activity-user-id').change();
  assert.equal(ui.node('#activity-user-id').value, 'alex-1');
  ui.node('#clear-activity-filter').click();
  assert.equal(ui.node('#activity-user-id').value, '');
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  assert.ok(html.includes('<label>Station<select id="activity-station">'));
  assert.ok(html.includes('<label>userID (name of the person)<select id="activity-user-id">'));
});

test('invalid time ranges show an error, and old station responses cannot replace current activity', async () => {
  const ui = harness();
  ui.node('#activity-from').value = '2026-10-21T00:00:00+08:00';
  ui.node('#activity-to').value = '2026-10-20T00:00:00+08:00';
  ui.context.renderActivity();
  assert.match(ui.node('#activity-filter-status').textContent, /valid time range/);
  ui.context.api = async () => { ui.context.state.user = { id: 'manager', role: 'MANAGER' }; return { receipts: [] }; };
  await ui.context.loadActivity();
  assert.equal(ui.context.state.activityReceipts.length, 6);
});

test('generated account userIDs appear in Recent activity without creating fake station activity', async () => {
  const ui = harness();
  ui.context.api = async () => ({ receipts: ui.receipts, people: [{ id: 'USR-123', name: '<New person>' }] });
  await ui.context.loadActivity();
  assert.ok(ui.node('#activity-user-id').innerHTML.includes('USR-123 (&lt;New person&gt;)'));
  assert.ok(ui.node('#activity-user-id').innerHTML.includes('value="USR-123">USR-123 (&lt;New person&gt;)'));
  assert.ok(ui.node('#activity').innerHTML.includes('<dt>UserID</dt><dd>alex-1</dd>'));
  ui.node('#activity-user-id').value = 'USR-123';
  ui.node('#activity-user-id').change();
  assert.equal(ui.node('#activity-user-id').value, 'USR-123');
  assert.match(ui.node('#activity').innerHTML, /No receipts match/);
  assert.equal(ui.context.state.activityReceipts.length, 6);
});

test('inbox entry opens in a modal, remembers seen state and restores focus on close', () => {
  const ui=harness(),saved=new Map(),classes=new Set(['approval-unseen']);
  const content={hidden:true},row={append(node){this.content=node;},classList:{remove:name=>classes.delete(name),add:name=>classes.add(name)}};
  const trigger={dataset:{openActivity:'2'},isConnected:true,closest:()=>row,focus(){this.focused=true;},addEventListener(_,handler){this.click=handler;}};
  const dialog=ui.node('#activity-detail-dialog');
  dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;dialog.onclose?.();};
  ui.node('#activity-detail-content').replaceChildren=node=>{dialog.content=node;};
  ui.context.$=(selector,root)=>root?content:ui.node(selector);
  ui.context['$'+'$']=selector=>selector==='[data-open-activity]'?[trigger]:[];
  ui.context.store={get:key=>saved.get(key),set:(key,value)=>saved.set(key,value)};
  ui.context.renderActivity();
  assert.ok(!ui.node('#activity').innerHTML.includes('<details'));
  assert.ok(ui.node('#activity').innerHTML.includes('activity-open'));
  trigger.click();
  assert.equal(dialog.open,true);assert.equal(dialog.content,content);assert.equal(content.hidden,false);
  assert.equal(ui.node('#activity-detail-title').textContent,'RC-2');
  assert.ok(classes.has('approval-seen'));
  assert.ok(saved.get('activity-seen:alex-2').includes('2'));
  ui.node('#activity-detail-close').onclick();
  assert.equal(dialog.open,false);assert.equal(content.hidden,true);assert.equal(row.content,content);assert.equal(trigger.focused,true);
});

test('email toolbar selects entries and marks only their local seen state', () => {
  const ui=harness(),saved=new Map();
  const checks=['1','2'].map(id=>({checked:false,dataset:{selectActivity:id},addEventListener(_,handler){this.change=handler;},closest(){return {classList:{toggle(){}}};}}));
  const buttons=['seen','unseen'].map(value=>({dataset:{markActivity:value},addEventListener(_,handler){this.click=handler;}}));
  ui.context['$'+'$']=selector=>selector==='[data-select-activity]'?checks:selector==='[data-mark-activity]'?buttons:[];
  ui.context.store={get:key=>saved.get(key),set:(key,value)=>saved.set(key,value)};
  ui.context.renderActivity();
  assert.ok(ui.node('#activity').innerHTML.includes('approval-bulk activity-inbox-toolbar'));
  assert.ok(ui.node('#activity').innerHTML.includes('approval-row activity-row'));
  ui.node('#activity-select-all').change({target:{checked:true}});
  assert.equal(ui.node('#activity-selection-count').textContent,'2 selected');
  assert.equal(buttons[0].disabled,false);
  buttons[0].click();assert.equal(saved.get('activity-seen:alex-2').length,2);
  buttons[1].click();assert.equal(saved.get('activity-seen:alex-2').length,0);
});

test('toolbar Undo checks permission, asks confirmation, and sends newest selected entries first', async () => {
  const ui=harness(),calls=[],messages=[];
  ui.context.state.user.role='OWNER';ui.receipts[2].reversible=true;
  const checks=['2','3'].map(id=>({checked:true,dataset:{selectActivity:id},addEventListener(){}}));
  ui.context['$'+'$']=selector=>selector==='[data-select-activity]'?checks:[];
  let confirmed=false;
  ui.context.confirmAction=async()=>confirmed;
  ui.context.id=()=> 'undo-test';ui.context.deviceId='test-device';
  ui.context.postAction=async url=>calls.push(url);
  ui.context.feedback=(...args)=>messages.push(args);
  ui.context.refreshStock=async()=>{};ui.context.loadActivity=async()=>{};
  ui.context.renderActivity();
  assert.equal(ui.node('#activity-undo-selected').disabled,false);
  await ui.node('#activity-undo-selected').click();
  assert.equal(calls.length,0);assert.equal(ui.context.state.busy,false);
  confirmed=true;await ui.node('#activity-undo-selected').click();
  assert.deepEqual(calls,['/api/custody/3/undo','/api/custody/2/undo']);
  assert.match(messages[0][0],/2 entries undone/);
  assert.equal(ui.node('#station-select').disabled,false);
  checks[0].dataset.selectActivity='1';ui.context.renderActivity();
  assert.equal(ui.node('#activity-undo-selected').disabled,true);
});
test('toolbar Undo stops on a rejected reversal and reports partial completion', async () => {
  const ui=harness(),calls=[],messages=[];
  ui.context.state.user.role='OWNER';ui.receipts[2].reversible=true;
  const checks=['2','3'].map(id=>({checked:true,dataset:{selectActivity:id},addEventListener(){}}));
  ui.context['$'+'$']=selector=>selector==='[data-select-activity]'?checks:[];
  ui.context.confirmAction=async()=>true;ui.context.id=()=> 'undo-test';ui.context.deviceId='test';
  ui.context.postAction=async url=>{calls.push(url);if(url.includes('/2/'))throw new Error('Later stock movement prevents undo.');};
  ui.context.feedback=(...args)=>messages.push(args);
  ui.context.refreshStock=async()=>{};ui.context.loadActivity=async()=>{};
  ui.context.renderActivity();await ui.node('#activity-undo-selected').click();
  assert.equal(calls.length,2);assert.match(messages[0][0],/1 entry undone.*Later stock movement/);
  assert.equal(messages[0][1],true);assert.equal(ui.context.state.busy,false);
});

test('activity paginates eight rows, clamps pages and resets page when filters change', () => {
  const ui=harness();
  ui.context.state.activityReceipts=Array.from({length:19},(_,index)=>({...ui.receipts[1],id:index+100,source_reference:'PAGE-REF-'+index,receipt_number:'PAGE-'+index}));
  ui.context.renderActivity();
  let markup=ui.node('#activity').innerHTML;
  assert.equal((markup.match(/data-open-activity=/g)||[]).length,8);
  assert.ok(markup.includes('1–8 of 19'));assert.ok(!markup.includes('PAGE-REF-8'));
  ui.context.renderActivity(2);markup=ui.node('#activity').innerHTML;
  assert.equal((markup.match(/data-open-activity=/g)||[]).length,8);
  assert.ok(markup.includes('9–16 of 19'));assert.ok(markup.includes('PAGE-REF-8'));assert.ok(!markup.includes('PAGE-REF-16'));
  ui.context.renderActivity(99);markup=ui.node('#activity').innerHTML;
  assert.equal((markup.match(/data-open-activity=/g)||[]).length,3);
  assert.ok(markup.includes('17–19 of 19'));assert.equal(ui.context.state.activityPage,3);
  ui.node('#activity-service').value='DINNER';ui.context.renderActivity();
  assert.equal(ui.context.state.activityPage,1);
  ui.context.renderActivity(3);ui.node('#activity-filter').submit({preventDefault(){}});
  assert.equal(ui.context.state.activityPage,1);
});

test('current accounts appear once without unused legacy station duplicates; recorded legacy work stays searchable',()=>{
 const ui=harness();
 ui.context.state.bootstrap.users=[{id:'kitchen-1',name:'Kitchen Lead',role:'KITCHEN'},{id:'USR-4',name:'Kitchen Lead',role:'KITCHEN'}];
 ui.context.state.activityPeople=[{id:'USR-4',name:'Kitchen Lead',role:'KITCHEN'}];
 ui.context.state.activityReceipts=[];
 ui.context.populateActivityFilters();
 assert.ok(!ui.node('#activity-user-id').innerHTML.includes('value="kitchen-1"'));
 assert.equal((ui.node('#activity-user-id').innerHTML.match(/value="USR-4"/g)||[]).length,1);
 ui.context.state.activityReceipts=[{actor_id:'kitchen-1',actor_name:'Kitchen Lead',actor_role:'KITCHEN',action:'REFILL'}];
 ui.context.populateActivityFilters();
 assert.ok(ui.node('#activity-user-id').innerHTML.includes('Kitchen Lead (previous station history)'));
 assert.ok(ui.node('#activity-user-id').innerHTML.includes('kitchen-1 (Kitchen Lead (previous station history))'));
 ui.node('#activity-user-id').value='kitchen-1';
 ui.context.populateActivityFilters();
 assert.equal(ui.node('#activity-user-id').value,'kitchen-1');
 assert.ok(ui.node('#activity-action').innerHTML.includes('REFILL'));
});

test('Station groups multiple users and combines with the independent UserID filter',()=>{
 const ui=harness();
 ui.context.state.activityPeople=[{id:'alex-1',name:'Alex One',role:'KITCHEN'},{id:'alex-2',name:'Alex Two',role:'KITCHEN'},{id:'accountant',name:'Accountant',role:'ACCOUNTANT'}];
 for(const receipt of ui.receipts)receipt.actor_role=receipt.actor_id.startsWith('alex')?'KITCHEN':receipt.actor_id==='accountant'?'ACCOUNTANT':'MANAGER';
 ui.context.populateActivityFilters();
 ui.node('#activity-station').value='KITCHEN';ui.node('#activity-station').change();
 assert.equal(ui.node('#activity-filter-status').textContent,'3 of 6 receipts shown.');
 assert.ok(ui.node('#activity-user-id').innerHTML.includes('alex-1'));assert.ok(ui.node('#activity-user-id').innerHTML.includes('alex-2'));assert.ok(!ui.node('#activity-user-id').innerHTML.includes('value="accountant"'));
 ui.node('#activity-user-id').value='alex-1';ui.node('#activity-user-id').change();
 assert.equal(ui.node('#activity-station').value,'KITCHEN');assert.equal(ui.node('#activity-filter-status').textContent,'2 of 6 receipts shown.');
 ui.node('#activity-station').value='ACCOUNTANT';ui.node('#activity-station').change();
 assert.equal(ui.node('#activity-user-id').value,'');assert.equal(ui.node('#activity-filter-status').textContent,'2 of 6 receipts shown.');
 ui.node('#clear-activity-filter').click();assert.equal(ui.node('#activity-station').value,'');assert.equal(ui.node('#activity-filter-status').textContent,'6 of 6 receipts shown.');
});
