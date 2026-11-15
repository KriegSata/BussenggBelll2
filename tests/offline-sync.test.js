const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { PendingSync } = require('../public/pending-sync');

function storage() {
  const data = new Map();
  return { get length() { return data.size; }, key: index => [...data.keys()][index],
    getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
}
function save(local, task, value = {}) {
  const key = `tong:pending:${value.userId || 'kitchen-1'}:${task}`;
  local.setItem(key, JSON.stringify({ key: task, path: '/api/service-logs', body: { kilos: 2 }, createdAt: 1, ...value }));
  return key;
}

test('queued data survives a reload and replays in order with its original station and submission ID', async () => {
  const local = storage();
  save(local, 'batch', { userId: 'kitchen-1', createdAt: 2 });
  save(local, 'delivery', { userId: 'accountant-1', createdAt: 1 });
  const queue = new PendingSync(local);
  const sent = [], settled = [];
  await queue.sync(async entry => { sent.push([entry.userId, entry.key]); return { receipt: { id: 1 } }; }, async entry => settled.push(entry.key));
  assert.deepEqual(sent, [['accountant-1', 'delivery'], ['kitchen-1', 'batch']]);
  assert.deepEqual(settled, ['delivery', 'batch']);
  assert.equal(queue.entries().length, 0);
});

test('a lost response retains the entry and retries the same key without a second server commit', async () => {
  const local = storage();
  save(local, 'batch');
  const committed = new Map();
  let calls = 0;
  const send = async entry => {
    if (!committed.has(entry.key)) committed.set(entry.key, { receipt: { id: 7 } });
    if (++calls === 1) throw Object.assign(new Error('Connection lost after commit'), { uncertain: true });
    return committed.get(entry.key);
  };
  await new PendingSync(local).sync(send, async () => {});
  assert.equal(new PendingSync(local).entries().length, 1);
  assert.equal(new PendingSync(local).entries()[0].error, 'Connection lost after commit');
  assert.ok(!new PendingSync(local).entries()[0].blocked);
  let receipt;
  await new PendingSync(local).sync(send, async (_entry, result) => { receipt = result.receipt; });
  assert.equal(committed.size, 1);
  assert.equal(receipt.id, 7);
  assert.equal(new PendingSync(local).entries().length, 0);
});

test('server validation blocks upload without deleting data or sending dependent entries', async () => {
  const local = storage();
  const first = save(local, 'delivery', { createdAt: 1 });
  save(local, 'batch', { createdAt: 2 });
  const queue = new PendingSync(local);
  let sent = 0;
  await queue.sync(async () => { sent++; throw Object.assign(new Error('Insufficient stock'), { status: 409 }); }, async () => {});
  assert.equal(queue.entries().length, 2);
  assert.equal(JSON.parse(local.getItem(first)).blocked, true);
  assert.equal(JSON.parse(local.getItem(first)).error, 'Insufficient stock');
  await queue.sync(async () => { sent++; }, async () => {});
  assert.equal(sent, 1);
});

test('settlement failure retains the idempotency key and concurrent sync calls cannot send it twice', async () => {
  const local = storage();
  save(local, 'batch');
  const queue = new PendingSync(local);
  await assert.rejects(queue.sync(async () => ({}), async () => { throw new Error('UI interrupted'); }), /UI interrupted/);
  assert.equal(queue.entries().length, 1);
  let release, calls = 0;
  const running = queue.sync(async () => { calls++; await new Promise(resolve => { release = resolve; }); return {}; }, async () => {});
  await queue.sync(async () => { calls++; }, async () => {});
  assert.equal(calls, 1);
  release(); await running;
  assert.equal(queue.entries().length, 0);
});

test('duplicate aliases upload once and a newer replacement entry is not erased', async () => {
  const local = storage();
  const first = save(local, 'inventory-management', { path: null, key: 'shared' });
  save(local, 'action:shared', { path: '/api/inventory/manage', key: 'shared' });
  const queue = new PendingSync(local);
  assert.equal(queue.entries().length, 1);
  assert.equal(queue.entries()[0].path, '/api/inventory/manage');
  await queue.sync(async () => ({}), async () => {
    local.setItem(first, JSON.stringify({ key: 'new-key', path: '/api/inventory/manage', body: { action: 'edit' } }));
  });
  assert.equal(queue.entries().length, 1);
  assert.equal(queue.entries()[0].key, 'new-key');
});

const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
test('pending writes fail explicitly when durable storage is unavailable while drafts can stay in memory', () => {
  const context = vm.createContext({ localStorage: { getItem() { throw new Error('Disabled'); }, setItem() { throw new Error('Full'); } } });
  vm.runInContext(source.slice(source.indexOf('const store ='), source.indexOf('const escapeHTML =')), context);
  assert.throws(() => vm.runInContext("store.set('pending:waiter-1:service', { key: 'test', body: {} })", context), /could not be cached/);
  vm.runInContext("store.set('draft:waiter-1:service', { kilos: 2 })", context);
  assert.equal(vm.runInContext("store.get('draft:waiter-1:service').kilos", context), 2);
});

test('offline GETs use their own station cache while POST failures remain unconfirmed', async () => {
  const cached = { items: [{ id: 1, name: 'Fish' }] };
  const context = vm.createContext({
    authGeneration: 0, state: { user: { id: 'waiter-1' } }, store: { get: key => key === 'api-cache:waiter-1:/api/inventory' ? cached : null },
    $: () => ({}), AbortSignal, fetch: async () => { throw new Error('Offline'); }
  });
  vm.runInContext(source.slice(source.indexOf('async function api('), source.indexOf('function updateSyncStatus(')), context);
  assert.equal(await context.api('/api/inventory'), cached);
  await assert.rejects(context.api('/api/service-logs', { method: 'POST', headers: { 'idempotency-key': 'same-key' } }), error => error.uncertain && /automatically/.test(error.message));
});

test('successful health checks trigger automatic sync, while offline health checks do not upload', async () => {
  let connected = true, uploads = 0;
  const context = vm.createContext({
    state: { user: { id: 'waiter-1' } }, AbortSignal, updateSyncStatus() {},
    api: async () => ({user:{id:'waiter-1'}}),
    $: () => ({ classList: { toggle() {} } }), fetch: async () => ({ ok: connected }),
    syncPendingEntries: async () => { uploads++; }
  });
  vm.runInContext(source.slice(source.indexOf('async function checkConnection('), source.indexOf("$('#retry-sync').addEventListener")), context);
  await context.checkConnection();
  assert.equal(uploads, 1);
  connected = false;
  await context.checkConnection();
  assert.equal(uploads, 1);
});


test('upload status counts only current account entries and explains failures without exposing entry contents', () => {
  const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  const code = source.slice(source.indexOf('function updateSyncStatus()'), source.indexOf('async function syncPendingEntries()'));
  const nodes = new Map();
  const node = id => { if (!nodes.has(id)) nodes.set(id, {textContent:'',hidden:false,children:[],replaceChildren(){this.children=[];},append(child){this.children.push(child);}}); return nodes.get(id); };
  const local=storage();save(local,'batch',{userId:'current',error:'Insufficient stock',blocked:true,body:{private:'do not display'}});save(local,'delivery',{userId:'other'});
  const queue=new PendingSync(local);
  const context={pendingSync:queue,state:{user:{id:'current'},busy:false},$:node,titles:{batch:'Log cooking'},document:{createElement:()=>({textContent:''})}};
  vm.runInNewContext(code+';updateSyncStatus();',context);
  assert.equal(node('#pending-upload-count').textContent,'1 pending upload');
  assert.equal(node('#sync-status').hidden,false);
  assert.match(node('#sync-errors').children[0].textContent,/Log cooking: Insufficient stock/);
  assert.doesNotMatch(node('#sync-errors').children[0].textContent,/do not display/);
  context.state.user.id='empty';vm.runInNewContext('updateSyncStatus()',context);
  assert.equal(node('#pending-upload-count').textContent,'0 pending uploads');assert.equal(node('#sync-status').hidden,true);assert.equal(node('#sync-errors').children.length,0);
});
