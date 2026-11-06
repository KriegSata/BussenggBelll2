const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');

function methodHarness() {
  const methods = ['CASH', 'BANK', 'GCASH', 'OTHER', 'NONE'];
  const makeClassList = () => ({ toggle() {} });
  const buttons = methods.map(method => ({ dataset: { eodMethod: method }, selected: 'false', classList: makeClassList(), getAttribute() { return this.selected; }, setAttribute(_name, value) { this.selected = value; } }));
  const panels = Object.fromEntries(methods.map(method => [method, { hidden: true, classList: makeClassList(), input: method === 'NONE' ? null : { disabled: true, required: false } }]));
  const activeInput = { value: '' };
  const fieldset = { hidden: false };
  const context = vm.createContext({
    $$: selector => selector === '[data-eod-method]' ? buttons : [],
    $: (selector, root) => {
      if (selector.startsWith('[data-eod-method-panel=')) return panels[selector.match(/"([A-Z]+)"/)[1]];
      if (selector === '[name]') return root.input;
      if (selector === 'fieldset[data-eod-role="ACCOUNTANT"]') return fieldset;
      if (selector === '#eod-active-payment-method') return activeInput;
      throw new Error(`Unexpected selector ${selector}`);
    }
  });
  vm.runInContext(app.slice(app.indexOf('function updateAccountantPaymentMethods('), app.indexOf('function renderEod(')), context);
  return { context, buttons, panels, activeInput };
}

test('accountant payment type tabs show one total at a time and restore saved selections', () => {
  const ui = methodHarness();
  ui.context.updateAccountantPaymentMethods('BANK');
  assert.equal(ui.panels.CASH.hidden, true);
  assert.equal(ui.panels.CASH.input.disabled, true);
  assert.equal(ui.panels.BANK.hidden, false);
  assert.equal(ui.panels.BANK.input.required, true);
  assert.equal(ui.panels.GCASH.hidden, true);
  ui.buttons[2].setAttribute('aria-selected', 'true');
  ui.buttons[1].setAttribute('aria-selected', 'false');
  ui.context.updateAccountantPaymentMethods();
  assert.equal(ui.panels.BANK.hidden, true);
  assert.equal(ui.panels.GCASH.hidden, false);
  assert.equal(ui.activeInput.value, 'GCASH');
});

test('Waiter has no guest count and Kitchen records reheating destination', () => {
  const waiter = html.match(/<fieldset data-eod-role="WAITER"[\s\S]*?<\/fieldset>/)[0];
  const kitchen = html.match(/<fieldset data-eod-role="KITCHEN"[\s\S]*?<\/fieldset>/)[0];
  assert.doesNotMatch(waiter, /guestCount|Guest count/);
  assert.match(waiter, /name="freezerFoodTaken"/);
  assert.match(waiter, /name="refillDishes"/);
  assert.match(waiter, /name="clockIn"/);
  assert.match(waiter, /name="clockOut"/);
  assert.match(waiter, /name="spoiledFood" type="text"/);
  assert.match(kitchen, /name="spoiledFood" type="text"/);
  assert.doesNotMatch(waiter, /name="spoiledKilos"/);
  assert.doesNotMatch(kitchen, /name="spoiledKilos"/);
  assert.match(kitchen, /name="reheatedFood"/);
  assert.match(kitchen, /name="reheatFor"/);
  assert.match(kitchen, /tomorrow lunch/i);
});

test('Accountant can select Other and enter its total', () => {
  const accountant = html.match(/<fieldset data-eod-role="ACCOUNTANT"[\s\S]*?<\/fieldset>/)[0];
  assert.match(accountant, /data-eod-method="OTHER"/);
  assert.match(accountant, /name="otherTotal"/);
});

function eodHarness() {
  const nodes = new Map(), calls = [], rendered = [];
  const chosen = [];
  let submissionId = 0;
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {
      value: '', textContent: '', hidden: true, disabled: false,
      classList: { remove() {} }
    });
    return nodes.get(selector);
  };
  const filters = ['#eod-date', '#eod-service', '#eod-generate'].map(node);
  node('#eod-date').value = '2026-11-01';
  node('#eod-service').value = 'LUNCH';
  const context = vm.createContext({
    state: { user: { id: 'waiter-1', role: 'WAITER' }, task: 'eod', busy: false },
    $: node, $$: selector => selector.startsWith('#eod-filter') ? filters : chosen,
    id: () => `eod-key-${++submissionId}`,
    FormData: class { entries() { return [['clockIn', '08:00'], ['clockOut', '17:00']]; } },
    api: (path, options) => new Promise((resolve, reject) => calls.push({ path, options, resolve, reject })),
    renderEod: report => { rendered.push(report); node('#eod-results').hidden = false; node('#eod-submit-form').hidden = false; }
  });
  vm.runInContext(app.slice(app.indexOf('let eodLoad ='), app.indexOf('function updateAccountantPaymentMethods(')), context);
  vm.runInContext(app.slice(app.indexOf('async function loadEod()'), app.indexOf('function renderEodInbox(')), context);
  return { context, node, calls, rendered, filters, chosen, submit: () => context.submitEod({ preventDefault() {}, currentTarget: {} }) };
}
const eodReport = (date = '2026-11-01', service = 'LUNCH', count = 1) => ({ date, service, totals: { count } });

test('EOD ignores responses after date, service, station or task changes', async () => {
  for (const change of [
    ui => { ui.node('#eod-date').value = '2026-11-02'; },
    ui => { ui.node('#eod-service').value = 'DINNER'; },
    ui => { ui.context.state.user = { id: 'kitchen-1', role: 'KITCHEN' }; },
    ui => { ui.context.state.task = 'overview'; },
    ui => { ui.context.resetEodPreview(); }
  ]) {
    const ui = eodHarness();
    const loading = ui.context.loadEod();
    change(ui);
    ui.calls[0].resolve(eodReport());
    await loading;
    assert.equal(ui.rendered.length, 0);
    assert.equal(ui.node('#eod-submit-form').hidden, true);
    await ui.submit();
    assert.equal(ui.calls.length, 1, 'stale context must not be submitted');
  }
});

test('only the latest EOD request can render or report a failure', async () => {
  for (const failOld of [false, true]) {
    const ui = eodHarness();
    const old = ui.context.loadEod();
    const latest = ui.context.loadEod();
    ui.calls[1].resolve(eodReport('2026-11-01', 'LUNCH', 2));
    await latest;
    if (failOld) ui.calls[0].reject(new Error('Old connection failed'));
    else ui.calls[0].resolve(eodReport());
    await old;
    assert.equal(ui.rendered.length, 1);
    assert.equal(ui.rendered[0].totals.count, 2);
    assert.equal(ui.node('#eod-status').textContent, '2 recorded entries.');
  }
});

test('changing a generated EOD context requires a new preview before submission', async () => {
  const ui = eodHarness();
  const loading = ui.context.loadEod();
  ui.calls[0].resolve(eodReport());
  await loading;
  ui.node('#eod-date').value = '2026-11-02';
  await ui.submit();
  assert.equal(ui.calls.length, 1);
  assert.equal(ui.node('#eod-submit-form').hidden, true);
  assert.match(ui.node('#eod-status').textContent, /Generate EOD/);
});

test('EOD submission binds the preview station/date/service and locks controls until refresh', async () => {
  const ui = eodHarness();
  const loading = ui.context.loadEod();
  ui.calls[0].resolve(eodReport());
  await loading;
  const submitting = ui.submit();
  const post = ui.calls[1];
  assert.equal(post.path, '/api/eod');
  assert.equal(post.options.headers['x-user-id'], 'waiter-1');
  assert.deepEqual(JSON.parse(post.options.body), {
    date: '2026-11-01', service: 'LUNCH', payload: { clockIn: '08:00', clockOut: '17:00' }, spoilageLogIds: []
  });
  assert.ok(ui.filters.every(field => field.disabled));
  assert.equal(ui.node('#station-select').disabled, true);
  await ui.submit();
  assert.equal(ui.calls.length, 2, 'double click must not submit twice');
  post.resolve({ report: { reference: 'EOD-1' } });
  await new Promise(resolve => setImmediate(resolve));
  ui.calls[2].resolve(eodReport());
  await submitting;
  assert.ok(ui.filters.every(field => !field.disabled));
  assert.equal(ui.node('#station-select').disabled, false);
  assert.equal(ui.context.state.busy, false);
});

test('failed EOD submission retains the preview and unlocks controls for retry', async () => {
  const ui = eodHarness();
  const loading = ui.context.loadEod();
  ui.calls[0].resolve(eodReport());
  await loading;
  const submitting = ui.submit();
  ui.calls[1].reject(new Error('Connection interrupted'));
  await submitting;
  assert.equal(ui.node('#eod-submit-form').hidden, false);
  assert.match(ui.node('#eod-submit-status').textContent, /Connection interrupted/);
  assert.ok(ui.filters.every(field => !field.disabled));
  assert.equal(ui.context.state.busy, false);
});

test('spoilage selections send only log IDs and retain the retry key after an uncertain response', async () => {
  const ui = eodHarness();
  const loading = ui.context.loadEod();
  ui.calls[0].resolve(eodReport());
  await loading;
  ui.chosen.push({ dataset: { spoilageLog: '12' } });
  const first = ui.submit();
  ui.calls[1].reject(Object.assign(new Error('Lost response'), { uncertain: true }));
  await first;
  const retry = ui.submit();
  assert.equal(ui.calls[1].options.headers['idempotency-key'], ui.calls[2].options.headers['idempotency-key']);
  assert.equal(ui.calls[1].options.body, ui.calls[2].options.body);
  assert.deepEqual(JSON.parse(ui.calls[2].options.body).spoilageLogIds, [12]);
  ui.calls[2].reject(new Error('Try again'));
  await retry;
  ui.chosen.length = 0;
  const corrected = ui.submit();
  assert.notEqual(ui.calls[3].options.headers['idempotency-key'], ui.calls[2].options.headers['idempotency-key']);
  ui.calls[3].reject(new Error('Try again'));
  await corrected;
});

test('spoilage picker restores submitted selections, escapes descriptions and excludes reversed corrections', () => {
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { hidden: false, innerHTML: '' });
    return nodes.get(selector);
  };
  const context = vm.createContext({
    $: node, kg: value => `${value} kg`,
    escapeHTML: value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  });
  vm.runInContext(app.slice(app.indexOf('function renderEodSpoilage('), app.indexOf('function renderEod(report)')), context);
  const row = { service_log_id: 12, name: '<img src=x>', reason: '<script>bad</script>', kilos: 2, service: 'LUNCH', source_reference: 'SERVICE-12' };
  context.renderEodSpoilage({ role: 'WAITER', spoilageOptions: [row], submission: { status: 'SUBMITTED', spoilage: [row] } });
  const output = node('#eod-spoilage-options').innerHTML;
  assert.match(output, /data-spoilage-log="12" checked disabled/);
  assert.match(output, /&lt;script&gt;/);
  assert.doesNotMatch(output, /<img|<script/);
  context.renderEodSpoilage({ role: 'KITCHEN', spoilageOptions: [], submission: { status: 'CORRECTION_REQUESTED', spoilage: [{ ...row, reversed: true }] } });
  assert.match(node('#eod-spoilage-options').innerHTML, /Reversed/);
  assert.match(node('#eod-spoilage-options').innerHTML, /excluded from this correction/);
  assert.doesNotMatch(node('#eod-spoilage-options').innerHTML, / checked/);
  context.renderEodSpoilage({ role: 'ACCOUNTANT', spoilageOptions: [row] });
  assert.equal(node('#eod-spoilage').hidden, true);
  assert.equal(node('#eod-spoilage-options').innerHTML, '');
});

test('submitted spoilage remains in the printable EOD results with its reversal status', () => {
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {
      innerHTML: '', classList: { add() {}, remove() {} },
      querySelectorAll: () => [], querySelector: () => ({}),
      insertAdjacentHTML(_position, html) { this.innerHTML += html; }
    });
    return nodes.get(selector);
  };
  const context = vm.createContext({
    $: node, $$: () => [], state: { user: { name: 'Waiter' } },
    kg: value => `${value} kg`, escapeHTML: value => String(value ?? '').replaceAll('<', '&lt;'),
    renderEodSpoilage() {}, updateAccountantPaymentMethods() {}
  });
  vm.runInContext(app.slice(app.indexOf('function reportTable('), app.indexOf('function barChart(')), context);
  vm.runInContext(app.slice(app.indexOf('function spoilageTable('), app.indexOf('function renderEodSpoilage(')), context);
  vm.runInContext(app.slice(app.indexOf('function renderEod(report)'), app.indexOf('async function loadEod()')), context);
  context.renderEod({ ...eodReport(), role: 'WAITER', entries: [], submission: {
    status: 'SUBMITTED', payload: {}, spoilage: [{ name: 'Humba', kilos: 2, reason: 'Spoiled', source_reference: 'SERVICE-12', service: 'LUNCH', reversed: true }]
  } });
  assert.match(node('#eod-results').innerHTML, /Submitted spoilage logs/);
  assert.match(node('#eod-results').innerHTML, /SERVICE-12/);
  assert.match(node('#eod-results').innerHTML, /Reversed after submission/);
  assert.equal(node('#print-eod').hidden, false);
});

test('saved history shows legacy labels, per-item units and review notes with escaped content', () => {
  const context = vm.createContext({
    kg: value => `${value} kg`,
    escapeHTML: value => String(value ?? '').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  });
  vm.runInContext(app.slice(app.indexOf('function reportTable('), app.indexOf('function barChart(')), context);
  vm.runInContext(app.slice(app.indexOf('function spoilageTable('), app.indexOf('function renderEodSpoilage(')), context);
  vm.runInContext(app.slice(app.indexOf('function eodHistoryHTML('), app.indexOf('function renderEod(report)')), context);
  const revision = { id: 1, revision_number: 1, legacy_baseline: true, captured_at: '2026-11-02T08:00:00Z', actor_id: 'waiter-1', report_snapshot: { status: 'REVIEWED', created_at: '2020-01-01', payload: { spoiledFood: '<script>bad</script>' }, reviewer_note: 'Old note' }, spoilage_snapshot: [], stock_snapshot: null };
  const history = { revisions: [revision], reviews: [{ revision_id: 1, action: 'review', reviewer_id: 'manager-1', note: '<img>Accepted', created_at: '2026-11-02' }] };
  const legacy = context.eodHistoryHTML(history);
  assert.match(legacy, /Legacy baseline/);
  assert.match(legacy, /Historical stock balances unavailable/);
  assert.match(legacy, /Old note/);
  assert.match(legacy, /&lt;img&gt;Accepted/);
  assert.doesNotMatch(legacy, /<script>|<img>/);
  revision.stock_snapshot = { items: [{ name: 'Milk', unit: 'litre', on_hand: 12, reserved: 2, available: 10, recorded_freezer_allocation: 0 }], batches: [] };
  const snapshot = context.eodHistoryHTML(history);
  assert.match(snapshot, /litre/);
  assert.match(snapshot, /not a verified physical closing count/);
  assert.match(snapshot, /recorded allocations/);
  assert.match(snapshot, /details open/);
  assert.match(app, /insertAdjacentHTML\('beforeend', eodHistoryHTML\(report.submission.history\)\)/);
  assert.doesNotMatch(app, /kg\(report.kitchen.(balance_left|freezer_balance)\)/);
});
