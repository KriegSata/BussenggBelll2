const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const code = source.slice(source.indexOf('function inventoryQuantity('), source.indexOf('function updateSummary('));

function render(items) {
  const table = { innerHTML: '' };
  const context = vm.createContext({ state: { bootstrap: { items } }, $: () => table,
    escapeHTML: value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;'),
    kg: value => `${value} kg` });
  vm.runInContext(code, context);
  context.renderStockOverview();
  return table.innerHTML;
}

test('legacy inventory appears in buckets without waiting for a server restart', () => {
  const items = [
    { name: 'Shrimp', category: 'Seafood', onHand: 30, reserved: 10 },
    { name: 'Vegetables', category: 'Produce' },
    { name: 'Humba', category: 'Prepared' },
    { name: 'Soap', category: 'Other' },
    { name: ' Ice ', category: 'Other' },
    { name: 'Drinking   Water', category: 'Other' }
  ];
  const html = render(items);
  const [raw, grocery] = html.split('<h4>Grocery');
  for (const name of ['Shrimp', 'Vegetables', 'Humba']) assert.ok(raw.includes(name));
  assert.ok(raw.includes('20 kg'));
  assert.ok(grocery.includes('Soap'));
  assert.ok(!html.includes(' Ice ') && !html.includes('Drinking'));
  assert.ok(!html.includes('No stock items'));
  assert.equal(items[0].category, 'Seafood');
});

test('canonical and case-varied categories never silently hide tracked stock', () => {
  const html = render([{ name: 'Fish', category: ' Raw Food ' }, { name: 'Rice', category: 'grocery (food & non-food)' }, { name: 'Custom supply', category: null }]);
  for (const name of ['Fish', 'Rice', 'Custom supply']) assert.ok(html.includes(name));
});

test('only genuinely empty buckets show the empty state', () => {
  const html = render([{ name: 'Fish', category: 'Seafood' }, { name: 'Ice', category: 'Other' }]);
  assert.equal(html.split('No stock items in this bucket.').length - 1, 1);
  assert.equal(render([]).split('No stock items in this bucket.').length - 1, 2);
});

test('hidden and removed items leave the display while visible items retain their order', () => {
  const html = render([
    { name: 'Shown first', category: 'raw food', visible: 1 },
    { name: 'Hidden supply', category: 'raw food', visible: 0 },
    { name: 'Removed supply', category: 'raw food', removed: 1 },
    { name: 'Shown second', category: 'raw food', visible: 1 }
  ]);
  assert.ok(!html.includes('Hidden supply') && !html.includes('Removed supply'));
  assert.ok(html.indexOf('Shown first') < html.indexOf('Shown second'));
});

function overviewHarness() {
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { innerHTML: '', textContent: '', disabled: false });
    return nodes.get(selector);
  };
  let managementError = Object.assign(new Error('API route not found.'), { status: 404 });
  let refreshed = false;
  const context = vm.createContext({
    state: { user: { id: 'owner-1', role: 'OWNER' }, bootstrap: { items: [] }, busy: false },
    $: node, $$: selector => selector === 'input, select, button' ? [node('#inventory-item-form button[type="submit"]'), node('management-input')] : [],
    oversightRoles: ['MANAGER', 'OWNER'], store: { get: () => null }, key: () => 'pending',
    escapeHTML: String, kg: value => `${value} kg`,
    refreshStock: async () => { refreshed = true; },
    api: async endpoint => {
      if (endpoint === '/api/dashboard') return { onHand: 20, reserved: 2, freezer: 3, cooked: 4 };
      if (managementError) throw managementError;
      return { items: [] };
    }
  });
  vm.runInContext(code + source.slice(source.indexOf('async function loadOverview('), source.indexOf('function reportTable(')), context);
  return { context, node, refreshed: () => refreshed, setError: error => { managementError = error; } };
}

test('an older server missing inventory management still renders overview and gives a restart instruction', async () => {
  const ui = overviewHarness();
  await ui.context.loadOverview();
  await ui.context.loadInventoryManager();
  assert.equal(ui.refreshed(), true);
  assert.match(ui.node('#metrics').innerHTML, /18 kg/);
  assert.match(ui.node('#inventory-management-status').textContent, /Restart the app server/);
  assert.equal(ui.node('#inventory-item-form button[type="submit"]').disabled, true);
  ui.setError(null);
  await ui.context.loadInventoryManager();
  assert.equal(ui.node('#inventory-item-form button[type="submit"]').disabled, false);
  assert.equal(ui.node('#inventory-management-status').textContent, '');
});

test('management connection failures do not hide stock totals or enable unsaved changes', async () => {
  const ui = overviewHarness();
  ui.setError(Object.assign(new Error('Connection interrupted.'), { uncertain: true }));
  await ui.context.loadOverview();
  await ui.context.loadInventoryManager();
  assert.match(ui.node('#metrics').innerHTML, /18 kg/);
  assert.match(ui.node('#inventory-management-status').textContent, /Reopen Manage inventory to retry/);
  assert.equal(ui.node('#inventory-item-form button[type="submit"]').disabled, true);
});

test('Manage inventory shortcut opens the separate inventory page for supervisors only', async () => {
  const code = source.slice(source.indexOf("$('#manage-inventory').addEventListener"), source.indexOf("$('#refresh-stock').addEventListener"));
  for (const role of ['OWNER', 'MANAGER', 'KITCHEN', 'WAITER', 'ACCOUNTANT']) {
    let click;
    const calls = [];
    vm.runInNewContext(code, {
      state: { user: { id: role, role }, busy: false }, oversightRoles: ['OWNER', 'MANAGER'],
      $: () => ({ addEventListener(_, handler) { click = handler; } }),
      setTask: async (...args) => calls.push(args)
    });
    await click();
    const allowed = ['OWNER', 'MANAGER'].includes(role);
    assert.equal(calls.length, allowed ? 1 : 0);
    if (allowed) assert.deepEqual(calls[0], ['inventory']);
  }
});

test('inventory editor is on its own page and absent from Overview', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const overview = html.slice(html.indexOf('data-panel="overview"'), html.indexOf('data-panel="inventory"'));
  assert.ok(!overview.includes('id="inventory-item-form"'));
  const inventory = html.slice(html.indexOf('data-panel="inventory"'), html.indexOf('data-panel="dishes"'));
  assert.ok(inventory.includes('id="inventory-item-form"'));
  assert.ok(!inventory.includes('Back to overview'));
});
