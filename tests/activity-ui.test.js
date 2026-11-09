const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const code = source.slice(source.indexOf('function populateActivityFilters('), source.indexOf('async function loadOverview('));

function harness() {
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { value: '', textContent: '', innerHTML: '', addEventListener(event, handler) { this[event] = handler; } });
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
    state: { user: { id: 'alex-2', role: 'WAITER' }, bootstrap: { users: [{ id: 'idle-person', name: 'No activity person' }] }, activityReceipts: receipts },
    $: node, $$: () => [], kg: value => `${value} kg`,
    escapeHTML: value => String(value ?? '').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;'),
    api: async () => ({ receipts })
  });
  vm.runInContext(code, context);
  node('#activity-filter').reset = () => {
    for (const selector of ['#activity-from', '#activity-to', '#activity-person', '#activity-user-id', '#activity-action', '#activity-service']) node(selector).value = '';
  };
  vm.runInContext(source.slice(source.indexOf("$('#activity-filter').addEventListener"), source.indexOf("$('#reports-filter')?.addEventListener")), context);
  return { context, node, receipts };
}

test('activity filters combine person ID, action, service and inclusive time boundaries', () => {
  const ui = harness();
  ui.node('#activity-person').value = 'alex-1';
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
  assert.ok(ui.node('#activity-person').innerHTML.includes('idle-person'));
  assert.ok(ui.node('#activity-person').innerHTML.includes('&lt;Alex&gt;'));
  assert.ok(ui.node('#activity-user-id').innerHTML.includes('alex-1 (&lt;Alex&gt;)'));
  assert.ok(ui.node('#activity-user-id').innerHTML.includes('alex-2 (&lt;Alex&gt;)'));
  assert.ok(ui.node('#activity-person').innerHTML.includes('value="alex-1">&lt;Alex&gt;</option>'));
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
  ui.node('#activity-person').value = 'nobody';
  ui.context.renderActivity();
  assert.match(ui.node('#activity').innerHTML, /No receipts match these filters/);
  ui.node('#clear-activity-filter').click();
  assert.equal(ui.node('#activity-filter-status').textContent, '6 of 6 receipts shown.');
  assert.ok(ui.node('#activity').innerHTML.includes('data-undo="2"'));
});

test('selecting a person limits actions to their history and clears incompatible selections', () => {
  const ui = harness();
  ui.node('#activity-action').value = 'RAW_RELEASED_TO_COOK';
  ui.node('#activity-person').value = 'accountant';
  ui.node('#activity-person').change();
  assert.equal(ui.node('#activity-action').value, '');
  assert.ok(ui.node('#activity-action').innerHTML.includes('PAYMENT_RELEASED'));
  assert.ok(ui.node('#activity-action').innerHTML.includes('DELIVERY_RECEIVED'));
  assert.ok(!ui.node('#activity-action').innerHTML.includes('RAW_RELEASED_TO_COOK'));
  assert.ok(!ui.node('#activity-action').innerHTML.includes('REFILL'));
  assert.equal(ui.node('#activity-filter-status').textContent, '2 of 6 receipts shown.');
  ui.node('#activity-action').value = 'PAYMENT_RELEASED';
  ui.context.populateActivityFilters();
  assert.equal(ui.node('#activity-action').value, 'PAYMENT_RELEASED');
  ui.node('#activity-person').value = 'alex-1';
  ui.node('#activity-person').change();
  assert.equal(ui.node('#activity-action').value, '');
  assert.ok(ui.node('#activity-action').innerHTML.includes('RAW_RELEASED_TO_COOK'));
  assert.ok(!ui.node('#activity-action').innerHTML.includes('PAYMENT_RELEASED'));
  assert.ok(!ui.node('#activity-action').innerHTML.includes('DELIVERY_RECEIVED'));
  ui.node('#clear-activity-filter').click();
  for (const action of ['REFILL', 'PAYMENT_RELEASED', 'RAW_RELEASED_TO_COOK']) assert.ok(ui.node('#activity-action').innerHTML.includes(action));
});

test('people without recent activity get no unrelated actions, and All people restores choices', () => {
  const ui = harness();
  ui.node('#activity-person').value = 'idle-person';
  ui.node('#activity-person').change();
  assert.equal(ui.node('#activity-action').innerHTML, '<option value="">All actions</option>');
  assert.match(ui.node('#activity').innerHTML, /No receipts match/);
  ui.node('#activity-person').value = '';
  ui.node('#activity-person').change();
  assert.ok(ui.node('#activity-action').innerHTML.includes('PAYMENT_RELEASED'));
  assert.equal(ui.node('#activity-filter-status').textContent, '6 of 6 receipts shown.');
});

test('the former Job control selects users by ID and name while Person retains names', () => {
  const ui = harness();
  ui.context.populateActivityFilters();
  ui.node('#activity-user-id').value = 'accountant';
  ui.node('#activity-user-id').change();
  assert.equal(ui.node('#activity-person').value, 'accountant');
  assert.ok(!ui.node('#activity-action').innerHTML.includes('RAW_RELEASED_TO_COOK'));
  assert.equal(ui.node('#activity-filter-status').textContent, '2 of 6 receipts shown.');
  ui.node('#activity-person').value = 'alex-1';
  ui.node('#activity-person').change();
  assert.equal(ui.node('#activity-user-id').value, 'alex-1');
  ui.node('#clear-activity-filter').click();
  assert.equal(ui.node('#activity-user-id').value, '');
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  assert.ok(html.includes('<label>Person<select id="activity-person">'));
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
  assert.ok(ui.node('#activity-person').innerHTML.includes('value="USR-123">&lt;New person&gt;'));
  assert.ok(ui.node('#activity').innerHTML.includes('UserID: alex-1'));
  ui.node('#activity-user-id').value = 'USR-123';
  ui.node('#activity-user-id').change();
  assert.equal(ui.node('#activity-person').value, 'USR-123');
  assert.match(ui.node('#activity').innerHTML, /No receipts match/);
  assert.equal(ui.context.state.activityReceipts.length, 6);
});
