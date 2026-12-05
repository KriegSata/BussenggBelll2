const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const approvalCode = source.slice(source.indexOf('let approvalLoad ='), source.indexOf('async function loadPayments('));

function harness(role, confirm = true) {
  const nodes = new Map();
  const buttons = [];
  const calls = [];
  const userId = `${role.toLowerCase()}-1`;
  const node = (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, {
      textContent: '', innerHTML: '', disabled: false, addEventListener(_, handler) { this.click = handler; },
      before() {}, after() {}, insertAdjacentHTML(_,markup) { this.innerHTML+=markup; }, replaceChildren() { this.innerHTML = ''; }
    });
    return nodes.get(selector);
  };
  const data = {
    '/api/approvals/price-changes': { approvals: [] },
    '/api/requests': { requests: [
      { id: 1, reference: 'REQ-1', status: 'DRAFT', requested_by_name: 'Kitchen', service: 'LUNCH', kilos: 2 },
      { id: 2, reference: 'REQ-2', status: 'APPROVED', requested_by_name: 'Kitchen', service: 'LUNCH', kilos: 1 },
      { id: 3, reference: 'REQ-3', status: 'CANCELLED' }
    ] },
    '/api/purchases': { purchases: [
      { id: 4, reference: 'PR-4', status: 'PENDING_APPROVAL', prepared_by: 'accountant-1', prepared_by_name: '<Accountant>', total_estimate: 100, authorization_limit: 105 },
      { id: 5, reference: 'PR-5', status: 'PENDING_APPROVAL', prepared_by: userId, prepared_by_name: role }
    ] },
    '/api/payments': { payments: [
      { id: 6, reference: 'PAY-6', status: 'PENDING_APPROVAL', prepared_by: 'accountant-1', amount: 100, method: 'CASH' },
      { id: 7, reference: 'PAY-7', status: 'RELEASED' }
    ] }
  };
  const context = vm.createContext({
    store: { get: () => [], set() {} },
    state: { user: { id: userId, role }, busy: false },
    oversightRoles: ['MANAGER', 'OWNER'],
    $: node,
    $$: selector => {
      if (selector === '[data-approval-details]') return []; 
      if (selector === '[data-approval-page]') return [];
      const markup = node('#approvals-list').innerHTML;
      if (selector === '[data-entry]') {
        buttons.length = 0;
        for (const match of markup.matchAll(/data-entry="(\d+)" data-action="(\w+)" (disabled)?/g)) buttons.push({ dataset: { entry: match[1], action: match[2] }, disabled: Boolean(match[3]), addEventListener(_, handler) { this.click = handler; } });
        return buttons;
      }
      if (selector === '[data-select]') {
        if (node('checks').markup !== markup) {
          node('checks').markup = markup;
          node('checks').items = [...markup.matchAll(/data-select="(\d+)" aria-label="[^"]*" (disabled)?/g)].map(match => ({ dataset: { select: match[1] }, checked: false, disabled: Boolean(match[2]), addEventListener(_, handler) { this.click = handler; } }));
        }
        return node('checks').items;
      }
      if (selector === '[data-bulk]') return ['approve', 'decline'].map(action => { const button = node('bulk-' + action); button.dataset = { bulk: action }; return button; });
      return buttons;
    },
    api: async (url) => data[url],
    requestMoney: value => '₱' + value,
    kg: (value) => `${value} kg`,
    escapeHTML: (value) => String(value ?? '').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    confirmAction: async () => confirm,
    postAction: async (...args) => calls.push(args),
    feedback: () => {},
    id: () => 'retry-key'
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/approval-inbox.js'), 'utf8'), context);
  vm.runInContext(approvalCode, context);
  return { context, node, buttons, calls };
}

test('price change cards restrict review actions to Owner', async () => {
  for (const role of ['MANAGER', 'OWNER']) {
    const ui = harness(role);
    const api = ui.context.api;
    ui.context.api = async path => path === '/api/approvals/price-changes'
      ? { approvals: [{ id: 100, invoice_reference: 'PRICE-100', requested_by: 'accountant-1', original_price: 10, requested_price: 12 }] }
      : api(path);
    await ui.context.loadApprovals();
    const markup = ui.node('#approvals-list').innerHTML;
    assert.ok(markup.includes('Price Change Request'));
    assert.equal(markup.includes('Owner review required'), role === 'MANAGER');
  }
});

for (const role of ['MANAGER', 'OWNER']) {
  test(`${role} sees actionable approvals and cannot approve their own purchase`, async () => {
    const ui = harness(role);
    await ui.context.loadApprovals();
    const markup = ui.node('#approvals-list').innerHTML;
    assert.equal(ui.node('#approvals-status').textContent, '4 items to review.');
    for (const label of ['Approve request', 'Approve purchase', 'Approve payment']) assert.ok(markup.includes(label));
    assert.ok(!markup.includes('Reserve stock'));
    assert.ok(!markup.includes('REQ-3'));
    assert.ok(!markup.includes('PAY-7'));
    assert.ok(markup.includes('&lt;Accountant&gt;'));
    assert.equal(ui.buttons[4].disabled, true);
    await ui.buttons[2].click();
    assert.deepEqual(ui.calls, [['/api/purchases/4/approve', 'retry-key']]);
    assert.equal(ui.node('#station-select').disabled, false);
    assert.equal(ui.context.state.busy, false);
  });
}

test('cancelled approval does not submit and restores controls', async () => {
  const ui = harness('MANAGER', false);
  await ui.context.loadApprovals();
  await ui.buttons[0].click();
  assert.equal(ui.calls.length, 0);
  assert.equal(ui.buttons[0].disabled, false);
  assert.equal(ui.node('#station-select').disabled, false);
});

test('non-supervisory stations cannot load approval queue', async () => {
  const ui = harness('KITCHEN');
  ui.context.api = async () => { throw new Error('Should not fetch approvals'); };
  await ui.context.loadApprovals();
  assert.equal(ui.buttons.length, 0);
});

test('approval fetch failure clears stale actions and offers retry', async () => {
  const ui = harness('OWNER');
  await ui.context.loadApprovals();
  ui.context.api = async () => { throw new Error('Offline'); };
  await assert.doesNotReject(ui.context.loadApprovals());
  assert.match(ui.node('#approvals-list').innerHTML, /No pending approvals/);
  assert.match(ui.node('#approvals-status').textContent, /refresh to retry/i);
});

test('select all includes only pending entries eligible for review and bulk decline uses decline endpoints', async () => {
  const ui = harness('OWNER');
  await ui.context.loadApprovals();
  ui.node('[data-select-all]').checked = true;
  ui.node('[data-select-all]').click({ target: { checked: true } });
  assert.equal(ui.node('[data-selection-count]').textContent, '3 selected');
  await ui.node('bulk-decline').click();
  assert.deepEqual(ui.calls.map(call => call[0]), ['/api/requests/1/decline', '/api/purchases/4/decline', '/api/payments/6/decline']);
});

test('opening an approval marks it seen per user and preserves it on refresh', () => {
  const saved = new Map(), handlers = {}, classes = new Set(['approval-unseen']);
  const label = {}, row = { classList: { remove: key => classes.delete(key), add: key => classes.add(key) } };
  const details = { dataset: { approvalDetails: '0' }, isConnected: true, focus() { handlers.focused = true; }, closest: () => row, addEventListener: (_, handler) => { handlers.open = handler; } };
  const list = { innerHTML: '', insertAdjacentHTML(_,markup) { this.innerHTML+=markup; } }, node = { addEventListener() {}, replaceChildren() {}, append() {} };
  const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; this.onclose?.(); } };
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/approval-inbox.js'), 'utf8'), context);
  const config = { list, entries: [{ id: 42, kind: 'requests', label: 'Stock request', reference: 'REQ-42', status: 'DRAFT', action: 'approve', button: 'Approve' }], userId: 'owner-1', state: { busy: false, user: { id: 'owner-1' } }, $: selector => selector === '#approval-detail-dialog' ? dialog : node, SELECT_ALL: selector => selector === '[data-approval-details]' ? [details] : [], escapeHTML: value => String(value ?? ''), requestMoney: String, store: { get: key => saved.get(key), set: (key, value) => saved.set(key, value) } };
  config['$' + '$'] = config.SELECT_ALL;
  context.renderApprovalInbox(config);
  assert.match(list.innerHTML, /approval-unseen/);
  assert.equal(saved.size, 0);
  handlers.open();
  assert.equal(dialog.open, true);
  dialog.close();
  assert.equal(handlers.focused, true);
  assert.ok(!list.innerHTML.includes('approval-read-label'));
  assert.ok(classes.has('approval-seen'));
  context.renderApprovalInbox(config);
  assert.match(list.innerHTML, /approval-seen/);
  context.renderApprovalInbox({ ...config, userId: 'manager-1' });
  assert.match(list.innerHTML, /approval-unseen/);
});

test('approvals show eight per page and bulk actions affect only that page', async () => {
  const ui=harness('OWNER');
  const requests=Array.from({length:19},(_,index)=>({id:index+1,reference:'PAGED-REQ-'+(index+1),status:'DRAFT',requested_by_name:'Kitchen',service:'LUNCH',kilos:1}));
  ui.context.api=async url=>url==='/api/requests'?{requests}:url==='/api/purchases'?{purchases:[]}:{payments:[]};
  await ui.context.loadApprovals();
  let markup=ui.node('#approvals-list').innerHTML;
  assert.equal((markup.match(/<article/g)||[]).length,8);assert.ok(markup.includes('1–8 of 19'));assert.ok(!markup.includes('PAGED-REQ-9'));
  ui.context.state.approvalPage=2;await ui.context.loadApprovals();markup=ui.node('#approvals-list').innerHTML;
  assert.equal((markup.match(/<article/g)||[]).length,8);assert.ok(markup.includes('9–16 of 19'));assert.ok(markup.includes('PAGED-REQ-9'));
  await ui.buttons[0].click();assert.equal(ui.calls[0][0],'/api/requests/9/approve');
  ui.calls.length=0;ui.node('[data-select-all]').click({target:{checked:true}});
  await ui.node('bulk-decline').click();
  assert.equal(ui.calls.length,8);assert.equal(ui.calls[0][0],'/api/requests/9/decline');assert.equal(ui.calls[7][0],'/api/requests/16/decline');
  ui.context.state.approvalPage=3;await ui.context.loadApprovals();markup=ui.node('#approvals-list').innerHTML;
  assert.equal((markup.match(/<article/g)||[]).length,3);assert.ok(markup.includes('17–19 of 19'));
  requests.splice(1);await ui.context.loadApprovals();assert.equal(ui.context.state.approvalPage,1);assert.ok(ui.node('#approvals-list').innerHTML.includes('1–1 of 1'));
});

test('approval popup keeps review facts and replenishment controls without helper paragraphs', async () => {
  const ui=harness('OWNER'),api=ui.context.api;
  ui.context.api=async path=>path==='/api/requests'?{requests:[{id:88,reference:'REQ-88',status:'DRAFT',requested_by_name:'Kitchen',service:'REPLENISHMENT',kilos:3,total_cost:1050,notes:'Automatic two-week replenishment proposal. Admin approval required.',replenishment_stock_item_id:1,forecast_basis:{days:30,averageDaily:1,target:14,available:8,onOrder:3,suggested:3},items:[{name:'Shrimp',quantity:3,unit:'kg',unitPrice:350}]}]}:api(path);
  await ui.context.loadApprovals();
  const html=ui.node('#approvals-list').innerHTML;
  for(const text of ['Requested by','Total amount','Stock requirement','Available now','Already on order','data-replenishment="88"','data-replenishment-company="88"','Shrimp']) assert.ok(html.includes(text),text);
  for(const helper of ['Two-week buffer from','Hermes delivery is not connected','Automatic two-week replenishment proposal','Another manager or owner must review']) assert.ok(!html.includes(helper),helper);
});

test('buying company shows per-item historical price and defaults to previous supplier', async () => {
  const ui=harness('OWNER'),api=ui.context.api;
  ui.context.requestMoney=value=>'₱'+Number(value).toFixed(2);
  ui.context.api=async path=>path==='/api/requests'?{requests:[{id:88,reference:'REQ-88',status:'DRAFT',forecast_basis:{available:8,onOrder:0,suggested:3},items:[{name:'Shrimp',quantity:3,unit:'kg'}],replenishment_suppliers:[{id:7,name:'Previous supplier',lastPrice:0},{id:8,name:'Other supplier',lastPrice:350},{id:9,name:'New supplier',lastPrice:null}]}]}:api(path);
  await ui.context.loadApprovals();
  const html=ui.node('#approvals-list').innerHTML;
  assert.match(html, /value="7" selected>Previous supplier — ₱0.00 \/ kg/);
  assert.match(html, /value="8">Other supplier — ₱350.00 \/ kg/);
  assert.match(html, /value="9">New supplier — No previous price/);
  assert.ok(html.includes('<option value="">Assign later</option>'));
});
