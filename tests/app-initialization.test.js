const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('report and item-cost components receive both DOM helpers at startup', () => {
  const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  const initialization = source.slice(source.indexOf('const reportTables ='), source.indexOf('const exportUI ='));
  assert.ok(initialization.includes('createItemCostChart'));
  const one = () => {}, many = () => [], calls = [];
  const component = options => { calls.push(options); return {}; };
  vm.runInNewContext(initialization, {
    $: one, $$: many, api() {}, state: {}, escapeHTML() {}, kg() {},
    createReportTables: component, createReportCharts: component, createItemCostChart: component
  });
  assert.equal(calls.length, 3);
  for (const options of calls.slice(1)) {
    assert.equal(options.$, one);
    assert.equal(options.$$, many);
  }
});
