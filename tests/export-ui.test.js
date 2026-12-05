const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../public/export-ui.js'), 'utf8');
function harness(role = 'OWNER', response) {
  let config, workbook, printed;
  const calls = [], nodes = new Map();
  const node = selector => { if (!nodes.has(selector)) nodes.set(selector, { value: 'monthly' }); return nodes.get(selector); };
  const context = vm.createContext({
    createExportOptions: () => ({ open: value => { config = value; } }),
    createExportWorkbook: sections => { workbook = sections; return new Blob(['workbook']); },
    Blob, URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} }, setTimeout() {},
    window: { focus() {} },
    document: { body: { append(element) { element.loaded?.(); } }, createElement: tag => tag === 'iframe' ? {
      addEventListener(event, handler) { if (event === 'load') this.loaded = handler; },
      remove() {}, contentWindow: { addEventListener() {}, focus() {}, print() {} },
      set srcdoc(value) { printed = value; }
    } : ({ click() {}, remove() {} }) }
  });
  vm.runInContext(source, context);
  const ui = context.createExportUI({
    api: async url => { calls.push(url); return response ? response(url) : { sections: [{ title: 'Raw food', headers: ['Item'], rows: [['A'], ['B'], ['C'], ['D'], ['E'], ['F']] }] }; },
    state: { user: { id: role, role, name: 'Test user' } }, $: node, escapeHTML: String, today: () => '2026-11-10'
  });
  return { ui, calls, node, config: () => config, workbook: () => workbook, printed: () => printed };
}
test('stock popup offers related categories and exports all returned rows for selected dates', async () => {
  const h = harness(); h.ui.open('stock', 'xlsx');
  const config = h.config();
  assert.deepEqual(Array.from(config.sections, row => row.id), ['raw', 'grocery', 'takeout']);
  const finish = await config.prepare({ sections: ['raw'], from: '2026-11-01', to: '2026-11-03' });
  finish();
  assert.equal(h.calls[0], '/api/exports/stock?period=custom&start=2026-11-01&end=2026-11-03&sections=raw');
  assert.equal(h.workbook()[0].rows.length, 6);
});
test('marketing export only offers takeout, and reports preselect their clicked section', () => {
  const marketing = harness('ONLINE_MARKETING'); marketing.ui.open('takeout', 'xlsx');
  assert.deepEqual(Array.from(marketing.config().sections, row => row.id), ['takeout']);
  const owner = harness(); owner.ui.open('reports', 'csv', 'payments');
  assert.deepEqual(Array.from(owner.config().sections.filter(row => row.selected), row => row.id), ['payments']);
  assert.equal(owner.config().from, '2026-10-12');
  assert.equal(owner.node('#reports-period').value, 'monthly');
});

test('kitchen movements export every returned row to Excel with dates, units and staff', async () => {
  const movements = Array.from({length: 8}, (_, index) => ({ createdAt: '2026-11-09T16:30:00Z', itemName: 'Dish liquid', action: index % 2 ? 'RETURN' : 'ISSUE', quantity: 2, unit: 'bottle', staffName: 'Kitchen Lead', note: 'Closing stock' }));
  const h = harness('OWNER', () => ({ movements }));
  h.ui.open('reports', 'xlsx', 'kitchenMovements');
  assert.deepEqual(Array.from(h.config().sections.filter(row => row.selected), row => row.id), ['kitchenMovements']);
  const finish = await h.config().prepare({sections:['kitchenMovements'],from:'2026-11-10',to:'2026-11-10'});
  finish();
  assert.equal(h.calls[0], '/api/kitchen-movements?from=2026-11-10&to=2026-11-10');
  const section = h.workbook()[0];
  assert.equal(section.rows.length, 8);
  assert.equal(section.rows[0][2], 'Pull Out');
  assert.equal(section.rows[1][2], 'Pull Back');
  assert.deepEqual(Array.from(section.rows[0].slice(3)), [2,'bottle','Kitchen Lead','Closing stock']);
  assert.equal(section.rows[0][0], new Intl.DateTimeFormat('en-PH', {timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'medium'}).format(new Date(movements[0].createdAt)));
});

test('Print / Save PDF includes kitchen movements and handles an empty selection range', async () => {
  const h = harness('MANAGER', () => ({movements:[]}));
  h.ui.open('reports','print','kitchenMovements');
  const finish = await h.config().prepare({sections:['kitchenMovements'],from:'2026-11-01',to:'2026-11-03'});
  await finish();
  assert.match(h.printed(), /Kitchen Movements/);
  assert.match(h.printed(), /Date \/ time \(Manila\)/);
  assert.match(h.printed(), /No records for this selection/);
  const accountant = harness('ACCOUNTANT');accountant.ui.open('reports','xlsx');
  assert.ok(!accountant.config().sections.some(row => row.id === 'kitchenMovements'));
});
