const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const code = source.slice(source.indexOf('function normalizeStockItems('), source.indexOf('function updateSummary('));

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
