const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const code = source.slice(source.indexOf('function eodDetailsHTML('),source.indexOf('function eodHistoryHTML(')) + source.slice(source.indexOf('function renderEodInbox('), source.indexOf('async function loadOverview('));
const reports = [
  { id: 1, role: 'WAITER', status: 'REVIEWED', submitted_by_name: 'Reviewed Person', report_date: '2026-11-09', service: 'LUNCH', reference: 'EOD-1', payload: {} },
  { id: 2, role: 'KITCHEN', status: 'SUBMITTED', submitted_by_name: '<Pending Person>', report_date: '2026-11-09', service: 'DINNER', reference: 'EOD-2', payload: { notes: '<script>alert(1)</script>' }, history: { revisions: [{ id: 27 }] } }
];
function harness() {
  const nodes = new Map(), calls = [];
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { innerHTML: '', textContent: '', hidden: false, disabled: false, value: '', dataset: {}, focus() { this.focused = true; } });
    return nodes.get(selector);
  };
  const context = vm.createContext({
    state: { user: { id: 'owner-1', role: 'OWNER' }, busy: false },
    $: node, $$: selector => selector.startsWith('details.report-eod-row') ? [{ dataset: { reportId: '2' } }] : [],
    api: async (url, options) => { calls.push({ url, options }); return { reports }; },
    reportPendingEods: 0, renderReportAlert() {},
    escapeHTML: value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;'),
    spoilageTable: () => 'No spoilage linked.', eodHistoryHTML: () => '<p>Saved revision history</p>'
  });
  vm.runInContext(code, context);
  return { node, calls, context };
}
test('EOD rows prioritize pending reports, retain open details and escape full review content', () => {
  const ui = harness(); ui.context.renderEodInbox(reports);
  const markup = ui.node('#eod-inbox-list').innerHTML;
  assert.ok(markup.indexOf('&lt;Pending Person&gt;') < markup.indexOf('Reviewed Person'));
  assert.match(markup, /data-report-id="2" data-eod-pending open/);
  assert.match(markup, /Saved revision history/);
  assert.match(markup, /&lt;script&gt;/);
  assert.ok(!markup.includes('<script>'));
  assert.equal(ui.context.pendingEodLabel(reports), '1 awaiting review');
  assert.equal(ui.context.pendingEodLabel([reports[0]]), 'All caught up');
});
test('requesting a correction requires a note and focuses its field without sending a request', async () => {
  const ui = harness(); await ui.context.reviewEod(2, 'correction');
  assert.equal(ui.calls.length, 0);
  assert.match(ui.node('#eod-review-message').textContent, /Add a review note/);
  assert.equal(ui.node('[data-eod-note="2"]').focused, true);
});
test('review submission binds the saved revision, blocks double submits, and unlocks after refresh', async () => {
  const ui = harness();
  Object.assign(ui.node('[data-eod-note="2"]'), { value: ' Checked totals ', dataset: { eodRevision: '27' } });
  const original = ui.context.api; let release;
  const gate = new Promise(resolve => { release = resolve; });
  ui.context.api = async (url, options) => { if (options) await gate; return original(url, options); };
  const saving = ui.context.reviewEod(2, 'review');
  assert.equal(ui.context.state.busy, true); assert.equal(ui.node('#station-select').disabled, true);
  await ui.context.reviewEod(2, 'review'); release(); await saving;
  assert.equal(ui.calls.filter(call => call.options).length, 1);
  assert.deepEqual(JSON.parse(ui.calls[0].options.body), { note: 'Checked totals', revisionId: 27 });
  assert.equal(ui.context.state.busy, false); assert.equal(ui.node('#station-select').disabled, false);
  assert.match(ui.node('#eod-review-message').textContent, /marked reviewed/);
});
test('a failed review keeps the note for retry and restores controls', async () => {
  const ui = harness(); ui.node('[data-eod-note="2"]').value = 'Keep this note';
  ui.context.api = async () => { throw Error('offline'); };
  await ui.context.reviewEod(2, 'review');
  assert.equal(ui.node('[data-eod-note="2"]').value, 'Keep this note');
  assert.equal(ui.context.state.busy, false); assert.equal(ui.node('#station-select').disabled, false);
  assert.match(ui.node('#eod-review-message').textContent, /offline/);
});

test('accountant EOD presents totals and payment activity without raw JSON or redundant fields',()=>{
  const ui=harness();
  ui.context.renderEodInbox([{...reports[0],role:'ACCOUNTANT',payload:{
    bankTotal:5100,cashCount:'',gcashTotal:'',variance:0,paymentMethods:'BANK',activePaymentMethod:'BANK',
    reconciliationNotes:'Settled <invoice>',pendingItems:'Next supplier invoice',
    activity:[{reference:'PAY-123',purchase_reference:'PR-456',supplier_name:'<Supplier>',amount:5100,method:'BANK',status:'RELEASED',created_at:'2026-12-05T06:34:33Z',approved_at:'2026-12-05T06:34:47Z',released_at:'2026-12-05T06:35:09Z'}]
  }}]);
  const html=ui.node('#eod-inbox-list').innerHTML;
  assert.match(html,/₱5,100\.00/);assert.match(html,/Balanced/);
  assert.match(html,/<table>/);assert.match(html,/PAY-123/);assert.match(html,/PR-456/);
  assert.match(html,/Bank transfer/);assert.match(html,/released/);assert.match(html,/Entered/);assert.match(html,/Approved/);assert.match(html,/Released/);
  assert.match(html,/&lt;Supplier&gt;/);assert.match(html,/Settled &lt;invoice&gt;/);
  assert.doesNotMatch(html,/"amount"|supplier_name|activePaymentMethod|Cash total|GCash total/);
});

test('structured legacy fields remain readable and escaped',()=>{
  const ui=harness();
  const html=ui.context.eodDetailsHTML({notes:{message:'<unsafe>',items:['A','B']},variance:'0'});
  assert.match(html,/&lt;unsafe&gt;/);assert.match(html,/<ul/);
  assert.match(html,/₱0\.00/);assert.doesNotMatch(html,/\[object Object\]|"message"/);
});
