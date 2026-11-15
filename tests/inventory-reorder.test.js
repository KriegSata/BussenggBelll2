const test = require('node:test');
const assert = require('node:assert/strict');
const { changeInventory } = require('../src/inventory-management');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function harness() {
  const items = [
    { id: 1, name: 'Fish', category: 'raw food', removed: 0, sortOrder: 1 },
    { id: 2, name: 'Shrimp', category: 'raw food', removed: 0, sortOrder: 2 },
    { id: 3, name: 'Rice', category: 'raw food', removed: 0, sortOrder: 3 },
    { id: 4, name: 'Soap', category: 'grocery (food & non-food)', removed: 0, sortOrder: 4 },
    { id: 5, name: 'Removed', category: 'raw food', removed: 1, sortOrder: 5 }
  ];
  const writes = [], audits = [];
  const db = { prepare: () => ({
    all: async () => items.slice().sort((a, b) => a.sortOrder - b.sortOrder),
    run: async (id, order) => { writes.push([id, order]); items.find(item => item.id === id).sortOrder = order; }
  }) };
  return { items, writes, audits, move: body => changeInventory(db, { action: 'move', ...body }, { id: 'owner-1' }, async (...args) => audits.push(args), () => '2026-10-21') };
}

test('drag moves an item before or after its target and saves the complete bucket order', async () => {
  const ui = harness();
  await ui.move({ id: 1, targetId: 3, position: 'after' });
  assert.deepEqual(ui.writes, [[2, 1], [3, 2], [1, 3]]);
  assert.equal(ui.items.find(item => item.id === 4).sortOrder, 4);
  assert.equal(ui.audits[0][1], 'INVENTORY_REORDERED');
  ui.writes.length = 0;
  await ui.move({ id: 1, targetId: 2, position: 'before' });
  assert.deepEqual(ui.writes, [[1, 1], [2, 2], [3, 3]]);
});

test('cross-bucket, removed, missing, self and invalid-position drops never change ordering', async () => {
  for (const body of [
    { id: 1, targetId: 4, position: 'before' }, { id: 1, targetId: 5, position: 'after' },
    { id: 5, targetId: 1, position: 'before' }, { id: 1, targetId: 99, position: 'before' },
    { id: 1, targetId: 1, position: 'after' }, { id: 1, targetId: 2, position: 'sideways' }
  ]) {
    const ui = harness();
    await assert.rejects(ui.move(body), /valid move/);
    assert.equal(ui.writes.length, 0);
  }
});

test('management renders grips and labeled eye icons instead of movement and visibility text buttons', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  const code = source.slice(source.indexOf('function inventoryQuantity('), source.indexOf('function updateSummary('));
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { innerHTML: '', textContent: '', value: '', disabled: false });
    return nodes.get(selector);
  };
  const context = vm.createContext({
    state: { user: { id: 'owner-1', role: 'OWNER' } }, oversightRoles: ['OWNER', 'MANAGER'],
    $: node, $$: () => [], store: { get: () => null }, key: () => 'pending', escapeHTML: String, requestMoney: value => Number(value || 0).toFixed(2),
    api: async () => ({ items: [
      { id: 1, name: 'Fish', category: 'raw food', visible: 1 },
      { id: 2, name: 'Shrimp', category: 'raw food', visible: 0 },
      { id: 3, name: 'Removed', category: 'raw food', removed: 1 }
    ] })
  });
  vm.runInContext(code, context);
  await context.loadInventoryManager();
  const html = node('#inventory-management-list').innerHTML;
  assert.ok(html.includes('data-inventory-drag="1"'));
  assert.ok(!html.includes('data-inventory-drag="3"'));
  assert.match(html, /aria-label="Hide Fish"><svg/);
  assert.match(html, /aria-label="Show Shrimp"><svg/);
  assert.ok(!html.includes('Move up') && !html.includes('Move down'));
});
