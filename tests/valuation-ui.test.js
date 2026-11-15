const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
function harness(api) {
  const nodes = new Map();
  const $ = selector => { if (!nodes.has(selector)) nodes.set(selector, { value: '', innerHTML: '', textContent: '', hidden: false }); return nodes.get(selector); };
  const state = { user: { id: 'owner-1', role: 'OWNER' }, task: 'valuation' };
  const context = vm.createContext({ state, $, api, Intl, Date, oversightRoles: ['OWNER', 'MANAGER'], requestMoney: value => `PHP ${value}`, escapeHTML: value => String(value).replaceAll('<', '&lt;'), inventoryQuantity: (value, unit) => `${value} ${unit}`, kg: value => `${value} kg` });
  vm.runInContext(source.slice(source.indexOf('function reportTable('), source.indexOf('let reportLoad =')), context);
  vm.runInContext(source.slice(source.indexOf('let valuationLoad ='), source.indexOf('function useStation(')), context);
  return { $, state, load: () => context.loadValuation() };
}
const report = { date: '2026-11-14', from: '2026-11-14', to: '2026-11-14', totalValue: 0, usageTotal: 0, missingPrices: 1, items: [{ name: '<unknown>', price: null, value: null, kilos: 2, unit: 'kg' }], usage: [] };
test('valuation renders unknown prices explicitly and warns that totals are incomplete', async () => {
  const ui = harness(async () => report); await ui.load();
  assert.match(ui.$('#valuation-table').innerHTML, /Unknown price/);
  assert.match(ui.$('#valuation-table').innerHTML, /&lt;unknown>/);
  assert.match(ui.$('#valuation-status').textContent, /Incomplete valuation/);
  assert.equal(ui.$('#valuation-results').hidden, false);
});
test('changing dates or stations while valuation loads cannot display a stale report', async () => {
  for (const change of [ui => { ui.$('#valuation-date').value = '2026-01-01'; }, ui => { ui.state.user.id = 'manager-1'; }, ui => { ui.state.task = 'reports'; }]) {
    let resolve; const ui = harness(() => new Promise(done => { resolve = done; }));
    const pending = ui.load(); change(ui); resolve(report); await pending;
    assert.equal(ui.$('#valuation-results').hidden, true);
  }
});
test('valuation failure offers retry and keeps old results hidden', async () => {
  const ui = harness(async () => { throw Error('Connection failed'); });
  await assert.rejects(ui.load, /Connection failed/);
  assert.match(ui.$('#valuation-status').textContent, /Update the report to retry/);
  assert.equal(ui.$('#valuation-results').hidden, true);
});
