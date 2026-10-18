const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const approvalCode = source.slice(source.indexOf('let approvalLoad ='), source.indexOf('async function loadPayments()'));

function harness(role, confirm = true) {
  const nodes = new Map();
  const buttons = [];
  const calls = [];
  const userId = `${role.toLowerCase()}-1`;
  const node = (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, {
      textContent: '', innerHTML: '', disabled: false,
      replaceChildren() { this.innerHTML = ''; }
    });
    return nodes.get(selector);
  };
  const data = {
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
    state: { user: { id: userId, role }, busy: false },
    oversightRoles: ['MANAGER', 'OWNER'],
    $: node,
    $$: () => {
      buttons.length = 0;
      for (const match of node('#approvals-list').innerHTML.matchAll(/data-approval-index="(\d+)" (disabled)?/g)) {
        buttons.push({ dataset: { approvalIndex: match[1] }, disabled: Boolean(match[2]), addEventListener(_, handler) { this.click = handler; } });
      }
      return buttons;
    },
    api: async (url) => data[url],
    kg: (value) => `${value} kg`,
    escapeHTML: (value) => String(value ?? '').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    confirmAction: async () => confirm,
    postAction: async (...args) => calls.push(args),
    feedback: () => {},
    id: () => 'retry-key'
  });
  vm.runInContext(approvalCode, context);
  return { context, node, buttons, calls };
}

for (const role of ['MANAGER', 'OWNER']) {
  test(`${role} sees actionable approvals and cannot approve their own purchase`, async () => {
    const ui = harness(role);
    await ui.context.loadApprovals();
    const markup = ui.node('#approvals-list').innerHTML;
    assert.equal(ui.node('#approvals-status').textContent, '5 items to review.');
    for (const label of ['Approve request', 'Reserve stock', 'Approve purchase', 'Approve payment']) assert.ok(markup.includes(label));
    assert.ok(!markup.includes('REQ-3'));
    assert.ok(!markup.includes('PAY-7'));
    assert.ok(markup.includes('&lt;Accountant&gt;'));
    assert.equal(ui.buttons[3].disabled, true);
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
  await assert.rejects(ui.context.loadApprovals(), /Offline/);
  assert.equal(ui.node('#approvals-list').innerHTML, '');
  assert.match(ui.node('#approvals-status').textContent, /Refresh approvals/);
});
