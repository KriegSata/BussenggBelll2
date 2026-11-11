const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const indexSource = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const code = source.slice(source.indexOf('let approvedPaymentPurchases ='), source.indexOf('function populateActivityFilters('));

function harness() {
  const nodes = new Map(), calls = [];
  const stored = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {
      value: '', innerHTML: '', textContent: '', disabled: false, hidden: false,
      classList: { classes: new Set(), add(name) { this.classes.add(name); }, remove(name) { this.classes.delete(name); }, contains(name) { return this.classes.has(name); } }, setCustomValidity() {}, setAttribute(name, value) { this[name] = value; }, focus() {},
      showModal() { this.open = true; }, close() { this.open = false; },
      querySelectorAll() { return this.tbodyCheckboxes || []; },
      addEventListener(event, handler) { this[event] = handler; },
      click(event) { this.click?.(event); },
      reset() {}
    });
    return nodes.get(selector);
  };
  const purchases = [
    { id: 11, reference: 'PR-101', supplier_id: 7, supplier_name: '<Market>', status: 'APPROVED', authorization_limit: 105, total_estimate: 100, released_total: 0, bank_name: 'Bank', items: [{ id: 111, name: 'Tuna', quantity: 1, unit: 'kg', unitPrice: 100, actualPaidPrice: 100 }] },
    { id: 12, reference: 'PR-102', supplier_id: 8, supplier_name: 'Seafood', status: 'APPROVED', total_estimate: 200, released_total: 0, bank_name: 'GCash' },
    { id: 13, reference: 'PR-999', supplier_name: 'Held supplier', status: 'HELD' }
  ];
  const records = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, reference: `PAY-${i + 1}`, purchase_reference: 'PR-101', created_at: '2026-10-21T00:00:00Z', amount: 10, status: 'APPROVED', method: 'CASH' }));
  const context = vm.createContext({
    state: { user: { id: 'accountant-1', role: 'ACCOUNTANT' } }, URLSearchParams,
    store: { get: key => stored.get(key), set: (key, value) => stored.set(key, value) }, key: (_kind, task) => task,
    id: () => 'payment-test-key', updateSyncStatus() {},
    $: (selector, root) => root?.querySelector ? root.querySelector(selector) : node(selector), $$: (selector, root) => root?.querySelectorAll ? root.querySelectorAll(selector) : [], requestMoney: value => `\u20b1${Number(value).toFixed(2)}`, escapeHTML: value => String(value ?? '').replaceAll('<', '&lt;').replaceAll('>', '&gt;'), feedback() {},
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

test('payment history keeps five-row pagination without the removed filter controls', async () => {
  const ui = harness();
  await ui.context.loadPayments(1);
  assert.equal(ui.calls[0][0], '/api/payments?page=1');
  assert.equal((ui.node('#payments').innerHTML.match(/<tr>/g) || []).length, 6);
  assert.equal(ui.node('#payments-previous').disabled, true);
  assert.equal(ui.node('#payments-next').disabled, false);
  await ui.context.loadPayments(3);
  assert.match(ui.node('#payments-page').textContent, /Page 3 of 3/);
  assert.equal(ui.node('#payments-next').disabled, true);
  assert.equal((ui.node('#payments').innerHTML.match(/<tr>/g) || []).length, 3);
});

test('Main Ledger selection updates the header and floating review bar while urgent rows stay separate', async () => {
  const ui = harness();
  await ui.context.loadPayments();
  ui.context.selectedPaymentPurchases.add(11);
  ui.context.renderPaymentDashboard();
  assert.match(ui.node('#payment-pending-list').innerHTML, /class="payment-invoice-link"[^>]*>PR-101/);
  assert.equal(ui.node('#payment-form').innerHTML, '');
  assert.doesNotMatch(ui.node('#payment-pending-list').innerHTML, />View</);
  assert.doesNotMatch(ui.node('#payment-pending-list').innerHTML, /data-pay-select=/);
  assert.match(ui.node('#payment-ledger-rows').innerHTML, /data-pay-select="11" checked/);
  assert.match(indexSource, /<th class="payment-select-heading">[\s\S]*id="payment-select-visible"/);
  assert.match(indexSource, /id="payment-clear-selection"/);
  assert.equal(ui.node('#payment-selection-bar').classList.contains('is-visible'), true);
  assert.equal(ui.node('#payment-clear-selection').classList.contains('is-visible'), true);
  assert.match(ui.node('#payment-selection-count').textContent, /1 selected/);
  assert.match(ui.node('#payment-selection-summary').textContent, /1 invoice selected \| Total:.*100\.00/);
  assert.match(ui.node('#payment-ledger-rows').innerHTML, />View<\/button>/);
  assert.match(ui.node('#payment-ledger-rows').innerHTML, /class="secondary payment-row-pay"[^>]*>Pay now<\/button>/);
  ui.context.selectedPaymentPurchases.clear();
  ui.context.renderPaymentDashboard();
  assert.equal(ui.node('#payment-clear-selection').classList.contains('is-visible'), false);
});

test('Main Ledger Select all only updates checkboxes inside its visible tbody', async () => {
  const ui = harness();
  await ui.context.loadPayments();
  const ledgerCheckbox = { checked: false, dataset: { paySelect: '11' } };
  ui.node('#payment-table').tbodyCheckboxes = [ledgerCheckbox];
  ui.node('#payment-table').change({ target: { checked: true, matches: selector => selector === '#payment-select-visible' } });
  assert.equal(ledgerCheckbox.checked, true);
  assert.equal(ui.context.selectedPaymentPurchases.has(11), true);
  assert.equal(ui.context.selectedPaymentPurchases.has(12), false);
  assert.match(ui.node('#payment-selection-count').textContent, /^1 selected$/);
  assert.doesNotMatch(ui.node('#payment-pending-list').innerHTML, /type="checkbox"/);
});

test('Due Date and Amount sort buttons independently toggle arrow direction', async () => {
  const ui = harness();
  await ui.context.loadPayments();
  assert.equal(ui.node('#payment-sort-due').textContent, 'Due date \u2191');
  assert.equal(ui.node('#payment-sort-amount').textContent, 'Amount \u2193');
  ui.node('#payment-sort-due').click();
  assert.equal(vm.runInContext('paymentSortField', ui.context), 'due_date');
  assert.equal(vm.runInContext('paymentSortAscending.due_date', ui.context), false);
  assert.equal(ui.node('#payment-sort-due').textContent, 'Due date \u2193');
  ui.node('#payment-sort-amount').click();
  assert.equal(vm.runInContext('paymentSortField', ui.context), 'amount');
  assert.equal(vm.runInContext('paymentSortAscending.amount', ui.context), true);
  assert.equal(ui.node('#payment-sort-amount').textContent, 'Amount \u2191');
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

test('Top urgent payment due dates show the right urgency class and badge', async () => {
  const ui = harness();
  await ui.context.loadPayments();
  const overdue = vm.runInContext("paymentDueUrgency('2026-11-10', '2026-11-11')", ui.context);
  assert.equal(overdue.badgeClass, 'payment-due-badge-overdue');
  assert.equal(overdue.label, 'Overdue by 1 day');
  const today = vm.runInContext("paymentDueUrgency('2026-11-11', '2026-11-11')", ui.context);
  assert.equal(today.label, 'Due today');
  assert.equal(today.badgeClass, 'payment-due-badge-overdue');
  const tomorrow = vm.runInContext("paymentDueUrgency('2026-11-12', '2026-11-11')", ui.context);
  assert.equal(tomorrow.label, 'Due tomorrow');
  assert.equal(tomorrow.badgeClass, 'payment-due-badge-urgent');
  const warning = vm.runInContext("paymentDueUrgency('2026-11-15', '2026-11-11')", ui.context);
  assert.equal(warning.badgeClass, 'payment-due-badge-warning');
  assert.equal(warning.label, '4 days left');
  const normal = vm.runInContext("paymentDueUrgency('2026-11-16', '2026-11-11')", ui.context);
  assert.equal(normal.badgeClass, 'payment-due-badge-normal');
  assert.equal(normal.label, '5 days left');
  assert.match(source, /class="payment-due-date">\$\{due\}<\/span>\$\{dueBadge\}/);
});

test('mixed supplier selection renders separate groups and pays only the clicked supplier group', async () => {
  const ui = harness();
  await ui.context.loadPayments();
  ui.context.selectedPaymentPurchases.add(11);
  ui.context.selectedPaymentPurchases.add(12);
  ui.context.openPaymentReview();
  const modal = ui.node('#payment-review-content').innerHTML;
  assert.match(modal, /Review payment \u00b7 &lt;Market&gt;/);
  assert.match(modal, /Review payment \u00b7 Seafood/);
  assert.match(modal, /Old PO Price/);
  assert.match(modal, /Actual Invoice Price/);
  assert.match(modal, /data-review-price[^>]+value="100\.00"/);
  const classes = new Set();
  const content = ui.node('#payment-review-content');
  const reasonSelect = { required: false, value: '', dataset: { invoiceId: '11', purchaseItemId: '111' }, closest: () => line };
  const reasonWrap = { hidden: true };
  const varianceCell = { textContent: '', classList: { add: name => classes.add(name), remove: (...names) => names.forEach(name => classes.delete(name)) } };
  const lineSubtotal = { textContent: '' };
  const line = { querySelector: selector => ({ '.payment-price-reason': reasonWrap, '[data-review-reason]': reasonSelect, '[data-review-variance]': varianceCell, '[data-review-line-subtotal]': lineSubtotal })[selector] };
  const actualPrice = { value: '125.00', dataset: { invoiceId: '11', purchaseItemId: '111', originalPrice: '100.00', quantity: '1' }, closest: selector => selector === '[data-review-line]' ? line : null };
  const invoiceGross = { textContent: '' }, invoiceBalance = { textContent: '' }, supplierTotal = { textContent: '' };
  const invoiceSection = { dataset: { releasedTotal: '0' }, querySelectorAll: selector => selector === '[data-review-price]' ? [actualPrice] : [], querySelector: selector => selector === '[data-review-invoice-gross]' ? invoiceGross : invoiceBalance };
  const supplierGroup = { querySelectorAll: selector => selector === '[data-review-invoice-balance]' ? [invoiceBalance] : [], querySelector: () => supplierTotal };
  content.querySelectorAll = selector => selector === '[data-review-invoice]' ? [invoiceSection] : selector === '[data-review-supplier]' ? [supplierGroup] : [];
  content.input({ target: { closest: selector => selector === '[data-review-price]' ? actualPrice : null } });
  assert.equal(reasonWrap.hidden, false);
  assert.match(varianceCell.textContent, /\+.*25\.00/);
  assert.equal(classes.has('payment-variance-high'), true);
  assert.match(lineSubtotal.textContent, /125\.00/);
  assert.match(invoiceGross.textContent, /125\.00/);
  assert.match(invoiceBalance.textContent, /125\.00/);
  assert.match(supplierTotal.textContent, /125\.00/);
  assert.match(ui.node('#payment-selection-summary').textContent, /325\.00/);
  reasonSelect.value = 'Market Fluctuation';
  content.change({ target: { closest: selector => selector === '[data-review-reason]' ? reasonSelect : null } });
  const payMarket = { dataset: { paymentConfirmSupplier: '7', paymentMethod: 'BANK' }, disabled: false };
  content.click({ target: { closest: () => payMarket } });
  await new Promise(resolve => setImmediate(resolve));
  const submission = ui.calls.find(([url, options]) => url === '/api/payments/batch' && options?.method === 'POST');
  assert.deepEqual(JSON.parse(submission[1].body).purchaseRequestIds, [11]);
  assert.deepEqual(JSON.parse(submission[1].body).priceAdjustments, [{ invoice_id: 11, purchase_item_id: 111, original_price: 100, actual_paid_price: 125, reason_for_change: 'Market Fluctuation' }]);
  assert.equal(ui.context.selectedPaymentPurchases.has(11), false);
  assert.equal(ui.context.selectedPaymentPurchases.has(12), true);
  assert.match(ui.node('#payment-review-content').innerHTML, /Review payment \u00b7 Seafood/);
  assert.doesNotMatch(ui.node('#payment-review-content').innerHTML, /Review payment \u00b7 &lt;Market&gt;/);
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
