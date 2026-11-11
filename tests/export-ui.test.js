const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../public/export-ui.js'), 'utf8');
function harness(role = 'OWNER') {
  let config, workbook;
  const calls = [], nodes = new Map();
  const node = selector => { if (!nodes.has(selector)) nodes.set(selector, { value: 'monthly' }); return nodes.get(selector); };
  const context = vm.createContext({
    createExportOptions: () => ({ open: value => { config = value; } }),
    createExportWorkbook: sections => { workbook = sections; return new Blob(['workbook']); },
    Blob, URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} }, setTimeout() {},
    document: { body: { append() {} }, createElement: () => ({ click() {}, remove() {} }) }
  });
  vm.runInContext(source, context);
  const ui = context.createExportUI({
    api: async url => { calls.push(url); return { sections: [{ title: 'Raw food', headers: ['Item'], rows: [['A'], ['B'], ['C'], ['D'], ['E'], ['F']] }] }; },
    state: { user: { id: role, role, name: 'Test user' } }, $: node, escapeHTML: String, today: () => '2026-11-10'
  });
  return { ui, calls, node, config: () => config, workbook: () => workbook };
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
