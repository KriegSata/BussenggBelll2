const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
function harness(items) {
  const rows = items.map(item => ({ dataset: { inventoryRow: String(item.id) }, hidden: false }));
  const input = { value: '' }, footer = { innerHTML: '' };
  const context = vm.createContext({ managedInventory: items, sortedInventory: () => items, inventoryPage: 0,
    $: selector => selector === '#inventory-name-filter' ? input : footer, $$: () => rows });
  vm.runInContext(source.slice(source.indexOf('function applyInventoryPage('), source.indexOf('let inventoryManagementAvailable =')), context);
  return { input, footer, context, visible: () => rows.filter(row => !row.hidden).map(row => Number(row.dataset.inventoryRow)), render: () => context.applyInventoryPage() };
}
test('inventory pages show eight rows, retain ordering and clamp the page after the item count shrinks', () => {
  const items = Array.from({ length: 19 }, (_, i) => ({ id: i + 1, name: `Rice ${i + 1}` }));
  const ui = harness(items); ui.render();
  assert.deepEqual(ui.visible(), [1,2,3,4,5,6,7,8]);
  assert.match(ui.footer.innerHTML, /1–8 of 19 items/);
  ui.context.inventoryPage = 1; ui.render(); assert.deepEqual(ui.visible(), [9,10,11,12,13,14,15,16]);
  ui.context.inventoryPage = 2; ui.render(); assert.deepEqual(ui.visible(), [17,18,19]);
  items.splice(10); ui.render(); assert.deepEqual(ui.visible(), [9,10]); assert.equal(ui.context.inventoryPage, 1);
});
test('name search filters all pages, ignores case and whitespace, and reports empty matches', () => {
  const ui = harness(Array.from({ length: 19 }, (_, i) => ({ id: i + 1, name: i < 10 ? `Rice ${i}` : `Shrimp ${i}` })));
  ui.context.inventoryPage = 2; ui.input.value = '  sHRimp  '; ui.render();
  assert.equal(ui.context.inventoryPage, 1); assert.deepEqual(ui.visible(), [19]);
  ui.context.inventoryPage = 0; ui.render(); assert.deepEqual(ui.visible(), [11,12,13,14,15,16,17,18]);
  ui.input.value = 'not found'; ui.render(); assert.deepEqual(ui.visible(), []);
  assert.match(ui.footer.innerHTML, /No matching items/); assert.ok(!ui.footer.innerHTML.includes('<nav'));
});
