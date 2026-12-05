const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const code = source.slice(source.indexOf('function reportTable('), source.indexOf('function useStation('));

test('all report sections collapse independently and printing preserves their open state', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  assert.equal((html.match(/<details class="[^"]*\breport-section\b[^"]*"/g) || []).length, 10);
  const sections = [{ open: false }, { open: true }];
  const events = {};
  vm.runInNewContext(source.slice(source.indexOf('let reportPrintState ='), source.indexOf("$('#refresh-backups')")), {
    state: { task: 'reports' }, $$: () => sections,
    window: { addEventListener: (event, handler) => { events[event] = handler; } }
  });
  events.beforeprint();
  assert.ok(sections.every(section => section.open));
  events.afterprint();
  assert.deepEqual(sections.map(section => section.open), [false, true]);
});

function harness(role = 'OWNER') {
  const nodes = new Map();
  const calls = [];
  const chartCalls = [];
  const tableCalls = [];
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { value: 'weekly', hidden: false, disabled: false, textContent: '', innerHTML: '', setAttribute() {} });
    return nodes.get(selector);
  };
  const data = {
    waste: { totalWaste: 2, wasteByDish: [{ name: '<dish>', total_kilos: 2, occurrences: 1 }], wasteByTime: [] },
    'inventory-turnover': { turnover: [] }, 'supplier-performance': { suppliers: [] },
    'cost-tracking': { summary: {}, variance: [] }, 'fulfillment-times': { averages: {}, requests: [] },
    'service-cost': { services: [] }, forecast: { forecast: [] },
    summary: { current: { waste: 2, kilos_out: 10, unweighed_takeouts: 0, estimated: 1200, paid: 500 }, previous: { waste: 1, kilos_out: 8, unweighed_takeouts: 0, estimated: 1000, paid: 500 }, range: { start: '2026-11-03', end: '2026-11-09' } }
  };
  const context = vm.createContext({
    state: { user: { id: role.toLowerCase() + '-1', role } },
    $: node, $$: () => [],
    reportCharts: { render(waste,range) { chartCalls.push({waste,range}); }, clear() {} },
    reportTables: { render(selector,rows,columns,options) { tableCalls.push({selector,rows,columns,options});node(selector).innerHTML='<table>'+rows.map(row=>'<tr>'+columns.map(column=>'<td>'+String(row[column.key]??'—').replaceAll('<','&lt;').replaceAll('>','&gt;')+'</td>').join('')+'</tr>').join('')+'</table>'; },clear() {} },
    api: async url => { calls.push(url); return data[url.split('/').pop().split('?')[0]]; },
    escapeHTML: value => String(value ?? '').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    kg: value => `${value} kg`
  });
  vm.runInContext(code, context);
  return { node, calls, chartCalls, tableCalls, context, data };
}

test('reports render for accountants with period applied to each period-dependent API', async () => {
  const ui = harness('ACCOUNTANT');
  await ui.context.loadReports();
  assert.equal(ui.node('#reports-results').hidden, false);
  assert.equal(ui.node('#print-reports').disabled, false);
  assert.ok(ui.node('#waste-table').innerHTML.includes('&lt;dish&gt;'));
  assert.ok(ui.calls.includes('/api/reports/fulfillment-times?period=weekly'));
  assert.ok(ui.calls.includes('/api/reports/service-cost?period=weekly'));
});

test('failed report refresh hides stale totals and disables printing', async () => {
  const ui = harness();
  await ui.context.loadReports();
  ui.context.api = async () => { throw new Error('offline'); };
  await assert.rejects(ui.context.loadReports(), /offline/);
  assert.equal(ui.node('#reports-results').hidden, true);
  assert.equal(ui.node('#print-reports').disabled, true);
  assert.match(ui.node('#reports-status').textContent, /offline/);
});

test('timestamp advances only after a successful refresh and survives loading and errors', async () => {
  const ui = harness();
  let now = Date.parse('2026-11-09T04:00:00Z');
  ui.context.Date = class extends Date { static now() { return now; } };
  await ui.context.loadReports();
  const first = ui.node('#reports-status').textContent;
  assert.match(first, /Nov 9, 2026/);
  assert.match(first, /12:00:00 PM/);
  now += 120000;
  ui.context.updateReportTimestamp();
  assert.equal(ui.node('#reports-status').textContent, first);
  const originalApi = ui.context.api;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  ui.context.api = async url => { await gate; return originalApi(url); };
  const loading = ui.context.loadReports(true);
  assert.equal(ui.node('#reports-status').textContent, `${first} · Refreshing reports…`);
  release();
  await loading;
  const latest = ui.node('#reports-status').textContent;
  assert.match(latest, /12:02:00 PM/);
  now += 120000;
  ui.context.api = async () => { throw new Error('offline'); };
  await assert.rejects(ui.context.loadReports(true), /offline/);
  ui.context.updateReportTimestamp();
  assert.equal(ui.node('#reports-status').textContent, `${latest} · Could not load reports. offline`);
});

test('a previous station report response cannot replace the current station view', async () => {
  const ui = harness();
  const originalApi = ui.context.api;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  ui.context.api = async url => { await gate; return originalApi(url); };
  const loading = ui.context.loadReports();
  ui.context.state.user = { id: 'kitchen-1', role: 'KITCHEN' };
  release();
  await loading;
  assert.equal(ui.node('#reports-results').hidden, true);
});

test('switching from Month to Week keeps the report visible while loading and replaces the totals', async () => {
  const ui = harness();
  ui.node('#reports-period').value = 'monthly';
  ui.data.summary.current.paid = 2100;
  await ui.context.loadReports();
  assert.match(ui.node('#reports-metrics').innerHTML, /₱2,100.00/);
  const originalApi = ui.context.api;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  ui.context.api = async url => { await gate; return originalApi(url); };
  ui.node('#reports-period').value = 'weekly';
  const loading = ui.context.loadReports();
  assert.equal(ui.node('#reports-results').hidden, false);
  assert.equal(ui.node('#print-reports').disabled, true);
  assert.match(ui.node('#reports-status').textContent, /Refreshing reports/);
  ui.data.summary.current.paid = 0;
  release();
  await loading;
  assert.equal(ui.node('#reports-results').hidden, false);
  assert.equal(ui.node('#print-reports').disabled, false);
  assert.doesNotMatch(ui.node('#reports-metrics').innerHTML, /₱2,100.00/);
  assert.match(ui.node('#reports-metrics').innerHTML, /vs last week/);
});

test('browser reload reuses the successful report and timestamp until 20 seconds have elapsed', async () => {
  const storage = new Map();
  let now = Date.parse('2026-11-09T04:00:00Z');
  const openPage = () => {
    const ui = harness();
    ui.context.Date = class extends Date { static now() { return now; } };
    ui.context.sessionStorage = { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) };
    return ui;
  };
  const first = openPage();
  await first.context.loadReports();
  const timestamp = first.node('#reports-status').textContent;
  assert.equal(first.calls.length, 8);
  now += 1000;
  const reloaded = openPage();
  await reloaded.context.loadReports();
  assert.equal(reloaded.calls.length, 0);
  assert.equal(reloaded.node('#reports-status').textContent, timestamp);
  assert.equal(reloaded.node('#reports-results').hidden, false);
  now += 19000;
  await reloaded.context.loadReports(true);
  assert.equal(reloaded.calls.length, 8);
  assert.match(reloaded.node('#reports-status').textContent, /12:00:20 PM/);
  reloaded.node('#reports-period').value = 'monthly';
  await reloaded.context.loadReports();
  assert.equal(reloaded.calls.length, 16);
});

test('backup list offers download to managers and restore only to owners', async () => {
  for (const role of ['OWNER', 'MANAGER']) {
    const ui = harness(role);
    ui.context.api = async () => ({ backups: [{ name: 'test.db', created: '2026-10-18T00:00:00Z', size: 1024 }] });
    await ui.context.loadBackups();
    const markup = ui.node('#backups').innerHTML;
    assert.ok(markup.includes('data-download-backup'));
    assert.equal(markup.includes('data-restore-backup'), role === 'OWNER');
  }
});


test('report charts receive the selected period and current waste data on every successful refresh', async () => {
  const ui=harness();await ui.context.loadReports();
  assert.equal(ui.chartCalls.length,1);
  assert.equal(ui.chartCalls[0].waste,ui.data.waste);
  assert.deepEqual(ui.chartCalls[0].range,ui.data.summary.range);
  ui.data.waste={totalWaste:4,wasteByDish:[],wasteByTime:[{date:'2026-11-09',total_kilos:4}]};
  ui.data.summary.range={start:'2026-10-11',end:'2026-11-09'};
  ui.node('#reports-period').value='monthly';await ui.context.loadReports();
  assert.equal(ui.chartCalls.length,2);
  assert.equal(ui.chartCalls[1].waste.totalWaste,4);
  assert.equal(ui.chartCalls[1].range.start,'2026-10-11');
});

 test('reports show ordered KPIs with real comparisons, correct units and waste flags', async () => {
  const ui = harness(); await ui.context.loadReports();
  const metrics = ui.node('#reports-metrics').innerHTML;
  assert.ok(metrics.indexOf('Discarded waste') < metrics.indexOf('Total kilos out'));
  assert.ok(metrics.indexOf('Total kilos out') < metrics.indexOf('Estimated purchases'));
  assert.match(metrics, /10 kg/); assert.match(metrics, /₱1,200.00/);
  assert.match(metrics, /▲ 100.0% vs last week/);
  assert.match(metrics, /Previous: 1 kg/);
  assert.match(ui.node('#reports-eod-alert-text').textContent, /Waste up 100.0%/);
  assert.equal(ui.node('#review-report-eods').hidden, true);
  assert.match(ui.node('#reports-status').textContent, /^Last updated .*\(Manila\)$/);
 });
 test('custom dates apply to all period-based requests; invalid ranges cannot export stale data', async () => {
  const ui = harness(); ui.node('#reports-period').value = 'custom';
  ui.node('#reports-start').value = '2026-10-01'; ui.node('#reports-end').value = '2026-10-10';
  await ui.context.loadReports();
  for (const endpoint of ['waste','inventory-turnover','cost-tracking','fulfillment-times','service-cost','summary']) assert.ok(ui.calls.includes('/api/reports/' + endpoint + '?period=custom&start=2026-10-01&end=2026-10-10'));
  ui.node('#reports-start').value = '2026-10-11';
  await assert.rejects(ui.context.loadReports(), /valid start and end/);
  assert.equal(ui.node('#reports-results').hidden, true);
  assert.equal(ui.node('#print-reports').disabled, true);
 });
 test('zero previous values show new activity without invented percentages', () => {
  const ui = harness(); const text = ui.context.reportComparison(10, 0, 'vs last month');
  assert.match(text, /▲ New activity vs last month/); assert.ok(!/Infinity|NaN/.test(text));
  assert.match(ui.context.reportComparison(0, 0, 'vs last month'), /No change/);
 });

test('period buttons apply immediately and enable date fields only for Custom', async () => {
  const ui = harness();
  const buttons = ['custom', 'weekly'].map(period => ({ dataset: { reportPeriod: period }, setAttribute() {}, addEventListener(_event, handler) { this.click = handler; } }));
  const dates = ['#reports-start', '#reports-end'].map(selector => Object.assign(ui.node(selector), { value: '', disabled: true, addEventListener() {} }));
  ui.context.$$ = selector => selector === '[data-report-period]' ? buttons : selector === '#reports-custom-dates input' ? dates : [];
  vm.runInContext(source.slice(source.indexOf('function setReportCustomOpen('), source.indexOf("$('#review-report-eods').addEventListener")), ui.context);
  buttons[0].click(); await new Promise(setImmediate);
  assert.equal(ui.node('#reports-custom-dates').hidden, false);
  assert.ok(dates.every(input => !input.disabled && /^\d{4}-\d{2}-\d{2}$/.test(input.value)));
  assert.ok(ui.calls.some(url => url.startsWith('/api/reports/summary?period=custom&start=')));
  const requestCount = ui.calls.length;
  buttons[0].click();
  assert.equal(ui.node('#reports-custom-dates').hidden, true);
  buttons[0].click();
  assert.equal(ui.node('#reports-custom-dates').hidden, false);
  assert.equal(ui.calls.length, requestCount);
  buttons[1].click(); await new Promise(setImmediate);
  assert.equal(ui.node('#reports-custom-dates').hidden, true);
  assert.ok(dates.every(input => input.disabled));
  assert.ok(ui.calls.includes('/api/reports/summary?period=weekly'));
});

test('report data tables receive typed numeric columns, missing invoice prices and clickable item cells',async()=>{
  const ui=harness();ui.data['cost-tracking'].items=[{stock_item_id:9,name:'<Chicken>',unit:'kg',estimated_cost:null,actual_cost:0,variance:0}];
  await ui.context.loadReports();
  assert.equal(ui.tableCalls.length,7);
  const costs=ui.tableCalls.find(call=>call.selector==='#cost-table');
  assert.equal(costs.columns[2].type,'currency');assert.equal(costs.rows[0].actual_cost,0);assert.equal(costs.rows[0].estimated_cost,null);
  assert.match(costs.columns[0].render('<Chicken>',costs.rows[0]),/&lt;Chicken&gt;/);
  assert.match(costs.columns[0].render('<Chicken>',costs.rows[0]),/data-item-cost="9"/);
  const service=ui.tableCalls.find(call=>call.selector==='#service-cost-table');
  assert.equal(service.columns.find(column=>column.key==='average_yield').format(.85),'85.0%');
  const forecast=ui.tableCalls.find(call=>call.selector==='#forecast-table');
  assert.equal(forecast.columns.find(column=>column.key==='available').format(12,{unit:'pack'}),'12 pack');
});
