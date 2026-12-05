const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const code = source.slice(source.indexOf('function inventoryQuantity('), source.indexOf('function updateSummary('));

test('a removed row appears once after removal and disappears on the next refresh', async () => {
  const table = { innerHTML: '' };
  let items = [
    { id: 1, name: 'Rice', itemType: 'RAW', removed: 0, visible: 1 },
    { id: 2, name: 'Humba men', itemType: 'DISH', removed: 1 }
  ];
  const context = vm.createContext({
    state: { user: { id: 'owner-1', role: 'OWNER' } }, oversightRoles: ['OWNER', 'MANAGER'],
    api: async () => ({ items }), inventoryManagementAvailable: true, managedInventory: [],
    store: { get: () => null }, key: () => 'pending', $: () => table,
    escapeHTML: value => String(value ?? ''), inventoryQuantity: value => String(value ?? 0),
    requestMoney: value => String(value ?? 0), inventorySortHeader: () => '',
    applyInventorySort() {}, lockInventoryManager() {}
  });
  vm.runInContext(source.slice(source.indexOf('async function loadInventoryManager('), source.indexOf('async function saveInventoryChange(')), context);
  await context.loadInventoryManager();
  assert.ok(table.innerHTML.includes('Rice'));
  assert.ok(!table.innerHTML.includes('Humba men'));
  items = items.map(item => ({ ...item, removed: 1 }));
  await context.loadInventoryManager(1);
  assert.ok(table.innerHTML.includes('Rice'));
  assert.ok(table.innerHTML.includes('Restore'));
  assert.ok(!table.innerHTML.includes('Humba men'));
  await context.loadInventoryManager();
  assert.ok(!table.innerHTML.includes('Rice'));
  assert.ok(!table.innerHTML.includes('Humba men'));
  assert.equal(items.length, 2);
});

function render(items, buckets = []) {
  const table = { innerHTML: '', setAttribute() {} };
  const context = vm.createContext({ state: { bootstrap: { items } }, $: () => table,
    escapeHTML: value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;'),
    requestMoney: value => `₱${Number(value).toFixed(2)}`, kg: value => `${value} kg` });
  vm.runInContext(code, context);
  vm.runInContext(`expandedOverviewBuckets.clear(); ${JSON.stringify(buckets)}.forEach(bucket => expandedOverviewBuckets.add(bucket));`, context);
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

test('hidden stock is included and removed items excluded while retaining order', () => {
  const html = render([
    { name: 'Shown first', category: 'raw food', visible: 1 },
    { name: 'Hidden supply', category: 'raw food', visible: 0 },
    { name: 'Removed supply', category: 'raw food', removed: 1 },
    { name: 'Shown second', category: 'raw food', visible: 1 }
  ]);
  assert.ok(html.includes('Hidden supply') && !html.includes('Removed supply'));
  assert.ok(html.indexOf('Shown first') < html.indexOf('Shown second'));
});

function overviewHarness() {
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { innerHTML: '', textContent: '', value: '', disabled: false, setAttribute() {} });
    return nodes.get(selector);
  };
  let managementError = Object.assign(new Error('API route not found.'), { status: 404 });
  let refreshed = false;
  const context = vm.createContext({
    state: { user: { id: 'owner-1', role: 'OWNER' }, bootstrap: { items: [] }, busy: false },
    $: node, $$: selector => selector === 'input, select, button' ? [node('#inventory-item-form button[type="submit"]'), node('management-input')] : [],
    takeout: { load: async () => {} }, oversightRoles: ['MANAGER', 'OWNER'], store: { get: () => null }, key: () => 'pending',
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

test('inventory editor is on its own page, includes priceNote input, and is absent from Overview', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const overview = html.slice(html.indexOf('data-panel="overview"'), html.indexOf('data-panel="inventory"'));
  assert.ok(!overview.includes('id="inventory-item-form"'));
  const inventory = html.slice(html.indexOf('data-panel="inventory"'), html.indexOf('data-panel="dishes"'));
  assert.ok(inventory.includes('id="inventory-item-form"'));
  assert.ok(inventory.includes('name="priceNote"'));
  assert.ok(!inventory.includes('Back to overview'));
});


test('overview uses inventory prices and all-stock mode includes hidden stock but excludes dishes and removed items', () => {
  const html = render([
    { name: 'Shrimp', category: 'raw food', onHand: 5, reserved: 2, usualPrice: 350, unit: 'kg' },
    { name: 'Hidden soap', category: 'Other', visible: 0 },
    { name: 'Removed', category: 'raw food', removed: 1 },
    { name: 'Dish', category: 'raw food', itemType: 'DISH' }
  ]);
  assert.ok(html.includes('Hidden soap') && html.includes('Shrimp'));
  assert.ok(!html.includes('<strong>Removed') && !html.includes('<strong>Dish'));
  assert.ok(html.includes('₱350.00 / kg'));
  assert.ok(!html.includes('Stock value') && !html.includes('₱1750.00'));
  assert.ok(html.includes('5 kg') && html.includes('3 kg'));
});


test('each category defaults to five rows and expands independently', () => {
  const items = Array.from({ length: 8 }, (_, i) => ({ name: `Raw${i}`, category: 'raw food' }))
    .concat(Array.from({ length: 7 }, (_, i) => ({ name: `Grocery${i}`, category: 'Other' })));
  const normal = render(items);
  assert.equal((normal.match(/<tbody>/g) || []).length, 2);
  assert.equal((normal.match(/<strong>/g) || []).length, 10);
  assert.ok(!normal.includes('Raw5') && !normal.includes('Grocery5'));
  const raw = render(items, ['raw food']);
  assert.ok(raw.includes('Raw7') && !raw.includes('Grocery5'));
  assert.equal((raw.match(/<strong>/g) || []).length, 13);
  const grocery = render(items, ['grocery (food & non-food)']);
  assert.ok(grocery.includes('Grocery6') && !grocery.includes('Raw5'));
  const all = render(items, ['raw food', 'grocery (food & non-food)']);
  assert.equal((all.match(/<strong>/g) || []).length, 15);
  assert.match(raw, /Show less/);
  assert.match(normal, /Show all/);
});

test('reorder items lead each overview category before the five-row limit and keep inventory order intact', () => {
  const items = ['raw food', 'Other'].flatMap((category, bucket) => [
    ...Array.from({ length: 6 }, (_, i) => ({ name: `Available${bucket}-${i}`, category, onHand: 20, reorderPoint: 2 })),
    { name: `ReservedLow${bucket}`, category, onHand: 10, reserved: 8, reorderPoint: 2 },
    { name: `Empty${bucket}`, category, onHand: 0, reorderPoint: 0 },
    { name: `Removed${bucket}`, category, onHand: 0, removed: 1 },
    { name: `Dish${bucket}`, category, onHand: 0, itemType: 'DISH' }
  ]);
  const original = JSON.stringify(items);
  for (const buckets of [[], ['raw food', 'grocery (food & non-food)']]) {
    const html = render(items, buckets);
    for (const bucket of [0, 1]) {
      assert.ok(html.indexOf(`ReservedLow${bucket}`) < html.indexOf(`Empty${bucket}`));
      assert.ok(html.indexOf(`Empty${bucket}`) < html.indexOf(`Available${bucket}-0`));
      assert.ok(html.indexOf(`Available${bucket}-0`) < html.indexOf(`Available${bucket}-1`));
      assert.ok(!html.includes(`Removed${bucket}`) && !html.includes(`Dish${bucket}`));
      assert.equal(html.includes(`Available${bucket}-5`), buckets.length > 0);
    }
    assert.equal((html.match(/<strong>/g) || []).length, buckets.length ? 16 : 10);
  }
  assert.equal(JSON.stringify(items), original);
});
