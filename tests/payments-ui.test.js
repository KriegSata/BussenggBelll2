const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const code = source.slice(source.indexOf('let approvedPaymentPurchases ='), source.indexOf('function populateActivityFilters('));

function harness() {
  const nodes = new Map(), calls = [];
  const stored = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {
      value: '', innerHTML: '', textContent: '', disabled: false, hidden: false,
      classList: { add() {}, remove() {} }, setCustomValidity() {}, setAttribute(name, value) { this[name] = value; }, focus() {},
      showModal() { this.open = true; }, close() { this.open = false; },
      querySelectorAll() { return this.tbodyCheckboxes || []; },
      addEventListener(event, handler) { this[event] = handler; },
      click(event) { this.click?.(event); },
      reset() { for (const selector of ['#payment-from', '#payment-to', '#payment-filter-amount', '#payment-filter-method']) node(selector).value = ''; }
    });
    return nodes.get(selector);
  };
  const purchases = [
    { id: 11, reference: 'PR-101', supplier_id: 7, supplier_name: '<Market>', status: 'APPROVED', authorization_limit: 105, total_estimate: 100, released_total: 0, bank_name: 'Bank', items: [{ name: 'Tuna', quantity: 2, unit: 'kg' }] },
    { id: 12, reference: 'PR-102', supplier_id: 8, supplier_name: 'Seafood', status: 'APPROVED', total_estimate: 200, released_total: 0, bank_name: 'GCash' },
    { id: 13, reference: 'PR-999', supplier_name: 'Held supplier', status: 'HELD' }
  ];
  const records = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, reference: `PAY-${i + 1}`, purchase_reference: 'PR-101', created_at: '2026-10-21T00:00:00Z', amount: 10, status: 'APPROVED', method: 'CASH' }));
  const context = vm.createContext({
    state: { user: { id: 'accountant-1', role: 'ACCOUNTANT' } }, URLSearchParams,
    store: { get: key => stored.get(key), set: (key, value) => stored.set(key, value) }, key: (_kind, task) => task,
    id: () => 'payment-test-key', updateSyncStatus() {},
    $: node, $$: () => [], requestMoney: value => `₱${Number(value).toFixed(2)}`, escapeHTML: value => String(value ?? '').replaceAll('<', '&lt;').replaceAll('>', '&gt;'), feedback() {},
    api: async (url, options) => {
      calls.push([url, options]);
      if (options?.method === 'POST') return { payment: { id: 99 } };
      if (url.startsWith('/api/purchases')) return { purchases };
      const page = Number(new URL(url, 'http://localhost').searchParams.get('page'));
      return { payments: records.slice((page - 1) * 5, page * 5), page, total: 12, totalPages: 3 };
    }
  });
  context.postAction = async (url, _key, body) => context.api(url, { method: 'POST', body: JSON.stringify(body) });
  vm.runInContext(code, context);
  context.selectedPaymentPurchases = vm.runInContext('selectedPaymentPurchases', context);
  return { context, node, calls };
}

test('payment dates are sent to the API and only five rows display per page', async () => {
  const ui = harness();
  ui.node('#payment-from').value = '2026-10-01';
  ui.node('#payment-to').value = '2026-10-21';
  await ui.context.loadPayments(1);
  assert.match(ui.calls[0][0], /page=1&from=2026-10-01&to=2026-10-21/);
  assert.equal((ui.node('#payments').innerHTML.match(/<tr>/g) || []).length, 6);
  assert.equal(ui.node('#payments-previous').disabled, true);
  assert.equal(ui.node('#payments-next').disabled, false);
  await ui.context.loadPayments(3);
  assert.match(ui.node('#payments-page').textContent, /Page 3 of 3/);
  assert.equal(ui.node('#payments-next').disabled, true);
  assert.equal((ui.node('#payments').innerHTML.match(/<tr>/g) || []).length, 3);
});

test('Main Ledger selection updates the inline review toolbar and keeps urgent rows separate', async () => {
  const ui = harness();
  await ui.context.loadPayments();
  ui.context.selectedPaymentPurchases.add(11);
  ui.context.renderPaymentDashboard();
  assert.match(ui.node('#payment-pending-list').innerHTML, /class="payment-invoice-link"[^>]*>PR-101/);
  assert.doesNotMatch(ui.node('#payment-pending-list').innerHTML, />View</);
  assert.doesNotMatch(ui.node('#payment-pending-list').innerHTML, /data-pay-select=/);
  assert.match(ui.node('#payment-table').innerHTML, /data-pay-select="11" checked/);
  assert.equal(ui.node('#payment-review-selected').hidden, false);
  assert.equal(ui.node('#payment-clear-selection').hidden, false);
  assert.match(ui.node('#payment-selection-count').textContent, /1 selected/);
  assert.match(ui.node('#payment-table').innerHTML, />View<\/button>/);
  assert.match(ui.node('#payment-table').innerHTML, />Pay now<\/button>/);
});

test('Main Ledger Select all only updates checkboxes inside its visible tbody', async () => {
  const ui = harness();
  await ui.context.loadPayments();
  const ledgerCheckbox = { checked: false, dataset: { paySelect: '11' } };
  ui.node('#payment-table').tbodyCheckboxes = [ledgerCheckbox];
  ui.node('#payment-select-visible').change({ target: { checked: true } });
  assert.equal(ledgerCheckbox.checked, true);
  assert.equal(ui.context.selectedPaymentPurchases.has(11), true);
  assert.equal(ui.context.selectedPaymentPurchases.has(12), false);
  assert.match(ui.node('#payment-selection-count').textContent, /^1 selected$/);
  assert.doesNotMatch(ui.node('#payment-pending-list').innerHTML, /type="checkbox"/);
});

test('Due Date and Amount sort buttons independently toggle arrow direction', async () => {
  const ui = harness();
  await ui.context.loadPayments();
  assert.equal(ui.node('#payment-sort-due').textContent, 'Due date ↑');
  assert.equal(ui.node('#payment-sort-amount').textContent, 'Amount ↓');
  ui.node('#payment-sort-due').click();
  assert.equal(vm.runInContext('paymentSortField', ui.context), 'due_date');
  assert.equal(vm.runInContext('paymentSortAscending.due_date', ui.context), false);
  assert.equal(ui.node('#payment-sort-due').textContent, 'Due date ↓');
  ui.node('#payment-sort-amount').click();
  assert.equal(vm.runInContext('paymentSortField', ui.context), 'amount');
  assert.equal(vm.runInContext('paymentSortAscending.amount', ui.context), true);
  assert.equal(ui.node('#payment-sort-amount').textContent, 'Amount ↑');
});

test('urgent rows INV-1001 and INV-1007 do not get the blue unread highlight', async () => {
  const ui = harness();
  await ui.context.loadPayments();
  const purchases = vm.runInContext('approvedPaymentPurchases', ui.context);
  purchases[0].reference = 'INV-1001';
  purchases[1].reference = 'INV-1007';
  ui.context.renderPaymentDashboard();
  assert.doesNotMatch(ui.node('#payment-pending-list').innerHTML, /class="row-unread"/);
  purchases[1].reference = 'INV-2000';
  ui.context.renderPaymentDashboard();
  assert.match(ui.node('#payment-pending-list').innerHTML, /class="row-unread"/);
});

test('mixed supplier selection renders separate groups and pays only the clicked supplier group', async () => {
  const ui = harness();
  await ui.context.loadPayments();
  ui.context.selectedPaymentPurchases.add(11);
  ui.context.selectedPaymentPurchases.add(12);
  ui.context.openPaymentReview();
  const modal = ui.node('#payment-review-content').innerHTML;
  assert.match(modal, /Review payment · &lt;Market&gt;/);
  assert.match(modal, /Review payment · Seafood/);
  const payMarket = { dataset: { paymentConfirmSupplier: '7', paymentMethod: 'BANK' }, disabled: false };
  ui.node('#payment-review-content').click({ target: { closest: () => payMarket } });
  await new Promise(resolve => setImmediate(resolve));
  const submission = ui.calls.find(([url, options]) => url === '/api/payments/batch' && options?.method === 'POST');
  assert.deepEqual(JSON.parse(submission[1].body).purchaseRequestIds, [11]);
  assert.equal(ui.context.selectedPaymentPurchases.has(11), false);
  assert.equal(ui.context.selectedPaymentPurchases.has(12), true);
  assert.match(ui.node('#payment-review-content').innerHTML, /Review payment · Seafood/);
  assert.doesNotMatch(ui.node('#payment-review-content').innerHTML, /Review payment · &lt;Market&gt;/);
});

test('typed purchase searches rank reference prefixes and match suppliers without including held purchases', async () => {
  const ui = harness();
  await ui.context.loadPayments();
  ui.node('#payment-purchase').value = 'pr-10';
  ui.node('#payment-purchase').input();
  assert.match(ui.node('#payment-purchase-match').textContent, /Closest match: PR-101/);
  assert.ok(ui.node('#payment-purchase-options').innerHTML.includes('PR-102'));
  assert.ok(!ui.node('#payment-purchase-options').innerHTML.includes('PR-999'));
  ui.node('#payment-purchase').value = 'market';
  ui.node('#payment-purchase').input();
  assert.match(ui.node('#payment-purchase-options').innerHTML, /&lt;Market&gt;/);
  assert.ok(!ui.node('#payment-purchase-options').innerHTML.includes('PR-102'));
  ui.node('#payment-purchase').value = 'PR-101';
  ui.node('#payment-purchase').input();
  assert.match(ui.node('#payment-purchase-match').textContent, /Selected: PR-101/);
});

test('submission maps the confirmed reference to its purchase ID and rejects incomplete matches', async () => {
  const ui = harness();
  await ui.context.loadPayments();
  ui.node('#payment-purchase').value = 'PR-10';
  await ui.node('#payment-form').submit({ preventDefault() {}, target: { reset() {} } });
  assert.ok(!ui.calls.some(([, options]) => options?.method === 'POST'));
  assert.match(ui.node('#payment-error').textContent, /Choose an approved purchase/);
  ui.node('#payment-purchase').value = 'PR-101';
  ui.node('#payment-amount').value = '50';
  ui.node('#payment-method').value = 'CASH';
  await ui.node('#payment-form').submit({ preventDefault() {}, target: { reset() {} } });
  const saved = ui.calls.find(([, options]) => options?.method === 'POST');
  assert.equal(JSON.parse(saved[1].body).purchaseRequestId, 11);
});

test('reversed dates block loading, and clearing the date filter resets pagination', async () => {
  const ui = harness();
  ui.node('#payment-from').value = '2026-10-22';
  ui.node('#payment-to').value = '2026-10-21';
  await ui.context.loadPayments();
  assert.equal(ui.calls.length, 0);
  assert.match(ui.node('#payment-filter-status').textContent, /From must/);
  ui.node('#clear-payment-filter').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ui.calls[0][0], '/api/payments?page=1');
});

const serverSource = fs.readFileSync(path.join(__dirname, '../src/server.js'), 'utf8');
const route = serverSource.slice(serverSource.indexOf('    if (req.method === "GET" && pathname === "/api/payments")'), serverSource.indexOf('    const purchaseAction ='));
async function getPayments(query) {
  const queries = [];
  const context = {
    req: { method: 'GET' }, res: {}, pathname: '/api/payments', url: new URL(`http://localhost/api/payments${query}`), PAYMENT_ALLOWANCE_RATE: 0.05,
    requireUser: async () => ({ role: 'ACCOUNTANT' }), json: async (_res, status, body) => ({ status, body }),
    db: { prepare(sql) { return {
      get: async (...params) => { queries.push([sql, params]); return { count: 12 }; },
      all: async (...params) => { queries.push([sql, params]); return []; }
    }; } }
  };
  return { result: await vm.runInNewContext(`(async () => {${route}})()`, context), queries };
}

test('server applies Manila date bounds before five-row pagination and clamps out-of-range pages', async () => {
  const { result, queries } = await getPayments('?from=2026-10-01&to=2026-10-21&page=2');
  assert.equal(result.status, 200);
  assert.equal(result.body.page, 2);
  assert.equal(result.body.totalPages, 3);
  assert.match(queries[1][0], /AT TIME ZONE 'Asia\/Manila'/);
  assert.match(queries[1][0], /LIMIT \? OFFSET \?/);
  assert.deepEqual(queries[1][1], [0.05, '2026-10-01', '2026-10-21', 5, 5]);
  assert.equal((await getPayments('?page=99')).result.body.page, 3);
  assert.equal((await getPayments('')).queries[1][1][1], 100);
});

test('server rejects invalid dates and page values before querying', async () => {
  for (const query of ['?from=2026-02-30', '?from=not-a-date', '?from=2026-10-22&to=2026-10-21', '?page=0', '?page=1.5', '?page=abc']) {
    const { result, queries } = await getPayments(query);
    assert.equal(result.status, 400, query);
    assert.equal(queries.length, 0);
  }
});

test('Record payment button opens and closes the form while other roles cannot open it', async () => {
  const ui = harness();
  ui.context.setPaymentFormOpen(false);
  ui.node('#toggle-payment-form').click();
  assert.equal(ui.node('#payment-form').hidden, false);
  assert.equal(ui.node('#toggle-payment-form')['aria-expanded'], 'true');
  ui.node('#toggle-payment-form').click();
  assert.equal(ui.node('#payment-form').hidden, true);
  assert.equal(ui.node('#toggle-payment-form').textContent, 'Record payment');
  ui.context.state.user.role = 'MANAGER';
  ui.context.setPaymentFormOpen(true);
  assert.equal(ui.node('#payment-form').hidden, true);
});

test('amount and method filters combine with dates and clear together', async () => {
  const ui = harness();
  ui.node('#payment-filter-amount').value = '50.25';
  ui.node('#payment-filter-method').value = 'CASH';
  ui.node('#payment-from').value = '2026-10-01';
  await ui.context.loadPayments(1);
  assert.match(ui.calls[0][0], /from=2026-10-01&amount=50.25&method=CASH/);
  ui.node('#clear-payment-filter').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ui.node('#payment-filter-amount').value, '');
  assert.equal(ui.node('#payment-filter-method').value, '');
  assert.equal(ui.calls.at(-2)[0], '/api/payments?page=1');
});

test('server applies exact amount and method predicates before counting and paginating', async () => {
  const { result, queries } = await getPayments('?page=1&amount=50.25&method=CASH');
  assert.equal(result.status, 200);
  assert.match(queries[0][0], /p.amount::numeric = \?::numeric AND p.method = \?/);
  assert.deepEqual(queries[0][1], ['50.25', 'CASH']);
  assert.deepEqual(queries[1][1], [0.05, '50.25', 'CASH', 5, 0]);
  assert.equal((await getPayments('?amount=0&method=GCASH')).result.status, 200);
  for (const query of ['?amount=-1', '?amount=abc', '?amount=1.001', '?method=UNKNOWN']) {
    const invalid = await getPayments(query);
    assert.equal(invalid.result.status, 400);
    assert.equal(invalid.queries.length, 0);
  }
});
