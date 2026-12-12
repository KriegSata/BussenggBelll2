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
    id: () => 'payment-test-key', updateSyncStatus() {}, bookingPaymentReview: { load() {} },
    $: (selector, root) => root?.querySelector ? root.querySelector(selector) : node(selector), $$: (selector, root) => root?.querySelectorAll ? root.querySelectorAll(selector) : [], requestMoney: value => `\u20b1${Number(value).toFixed(2)}`, escapeHTML: value => String(value ?? '').replaceAll('<', '&lt;').replaceAll('>', '&gt;'), feedback() {},
    api: async (url, options) => {
      calls.push([url, options]);
      if (options?.method === 'POST') return { payment: { id: 99 } };
      if (url.startsWith('/api/purchases')) return { purchases };
      const page = Number(new URL(url, 'http://localhost').searchParams.get('page'));
      const size = Number(new URL(url, 'http://localhost').searchParams.get('pageSize') || 5);
      return { payments: records.slice((page - 1) * size, page * size), page, total: 12, totalPages: Math.ceil(12/size) };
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

test('Main Ledger selection updates the header and inline review bar without the removed urgent section', async () => {
  assert.doesNotMatch(indexSource, /Top urgent payments|id="payment-pending-list"/);
  assert.match(indexSource, /id="refresh-payments"[^>]*>Refresh payments<\/button><button[^>]*data-page-action="payments"[^>]*id="payment-history-button"/);
  const ui = harness();
  await ui.context.loadPayments();
  ui.context.selectedPaymentPurchases.add(11);
  ui.context.renderPaymentDashboard();
  assert.equal(ui.node('#payment-form').innerHTML, '');
  assert.match(ui.node('#payment-ledger-rows').innerHTML, /data-pay-select="11" checked/);
  assert.match(indexSource, /<th class="payment-select-heading">[\s\S]*id="payment-select-visible"/);
  assert.match(indexSource, /id="payment-clear-selection"/);
  assert.equal(ui.node('#payment-selection-bar').classList.contains('is-visible'), true);
  assert.equal(ui.node('#payment-clear-selection').classList.contains('is-visible'), true);
  assert.match(ui.node('#payment-selection-count').textContent, /1 selected/);
  assert.match(ui.node('#payment-selection-summary').textContent, /1 selected.*100\.00/);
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
});

test('Due Date and Amount sort buttons independently toggle arrow direction', async () => {
  const ui = harness();
  await ui.context.loadPayments();
  assert.equal(ui.node('#payment-sort-due').textContent, 'Due date \u2191');
  assert.equal(ui.node('#payment-sort-amount').textContent, 'Amount \u2195');
  ui.node('#payment-sort-due').click();
  assert.equal(vm.runInContext('paymentSortField', ui.context), 'due_date');
  assert.equal(vm.runInContext('paymentSortAscending.due_date', ui.context), false);
  assert.equal(ui.node('#payment-sort-due').textContent, 'Due date \u2193');
  ui.node('#payment-sort-amount').click();
  assert.equal(vm.runInContext('paymentSortField', ui.context), 'amount');
  assert.equal(vm.runInContext('paymentSortAscending.amount', ui.context), true);
  assert.equal(ui.node('#payment-sort-amount').textContent, 'Amount \u2191');
});

test('pending payments reserve balances in both the ledger and checkout', async () => {
  const ui = harness();
  assert.equal(ui.context.paymentInvoiceBalance({ total_estimate: 100, payment_total: 70, released_total: 20 }), 30);
  await ui.context.loadPayments();
  vm.runInContext('approvedPaymentPurchases[0].payment_total = 70', ui.context);
  ui.context.selectedPaymentPurchases.add(11);
  ui.context.openPaymentReview();
  assert.match(ui.node('#payment-review-content').innerHTML, /data-current-balance="30"/);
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
  assert.doesNotMatch(modal, /data-review-price/);
  const group = { querySelector: selector => selector === '[data-custom-pay-input]' ? { value: '100.00' } : null };
  const payMarket = { dataset: { paymentConfirmSupplier: '7', paymentMethod: 'BANK' }, disabled: false, closest: () => group };
  ui.node('#payment-review-content').click({ target: { closest: () => payMarket } });
  await new Promise(resolve => setImmediate(resolve));
  const submission = ui.calls.find(([url, options]) => url === '/api/payments/batch' && options?.method === 'POST');
  assert.deepEqual(JSON.parse(submission[1].body).purchaseRequestIds, [11]);
  assert.deepEqual(JSON.parse(submission[1].body).priceAdjustments, [{ invoice_id: 11, purchase_item_id: 111, original_price: 100, actual_paid_price: 100, reason_for_change: null }]);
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
    payableQuantity:require('../src/payable-quantity').payableQuantity, req: { method: 'GET' }, res: {}, pathname: '/api/payments', url: new URL(`http://localhost/api/payments${query}`), PAYMENT_ALLOWANCE_RATE: 0.05,
    requireUser: async () => ({ role: 'ACCOUNTANT' }), json: async (_res, status, body) => ({ status, body }),
    db: { prepare(sql) { return {
      get: async (...params) => { queries.push([sql, params]); return { count: 12 }; },
      all: async (...params) => { queries.push([sql, params]); return []; }
    }; } }
  };
  return { result: await vm.runInNewContext(`(async () => {${route}})()`, context), queries };
}

test('server applies Cebu date bounds before five-row pagination and clamps out-of-range pages', async () => {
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

test('invoice row opens complete escaped details and review action uses the selected invoice', async () => {
  const ui = harness();
  const trigger = { dataset: { payDetail:'11' }, addEventListener(_,handler) { this.click=handler; } };
  const row = { addEventListener(_,handler) { this.click=handler; }, querySelector:()=>({ click:()=>trigger.click({preventDefault(){}}) }) };
  ui.context.$$ = selector => selector === '[data-pay-detail]' ? [trigger] : selector === '[data-payment-invoice]' ? [row] : [];
  await ui.context.loadPayments();
  vm.runInContext('approvedPaymentPurchases[0].is_read = true',ui.context);
  await row.click({ target:{ closest:()=>null } });
  assert.equal(ui.node('#payment-detail-dialog').open,true);
  const html=ui.node('#payment-detail-content').innerHTML;
  for(const value of ['PR-101','&lt;Market&gt;','Tuna','Available to pay','Payments awaiting approval','Account number','payment-detail-pay']) assert.ok(html.includes(value),value);
  assert.ok(!html.includes('<Market>'));
  ui.context.openPaymentReview=()=>{ui.reviewed=true;};
  ui.node('#payment-detail-pay').click();
  assert.equal(ui.node('#payment-detail-dialog').open,false);
  assert.equal(ui.context.selectedPaymentPurchases.has(11),true);
  assert.equal(ui.reviewed,true);
  ui.context.state.user.role='KITCHEN';
  ui.context.renderPaymentDashboard();
  await trigger.click({preventDefault(){}});
  assert.ok(!ui.node('#payment-detail-content').innerHTML.includes('id="payment-detail-pay"'));
});

test('inline Pay now groups multiple invoices per supplier and Clear resets selection', async () => {
  const ui=harness();
  await ui.context.loadPayments();
  vm.runInContext('approvedPaymentPurchases.push({...approvedPaymentPurchases[0], id:14, reference:"PR-104"})',ui.context);
  for(const id of [11,12,14]) ui.context.selectedPaymentPurchases.add(id);
  ui.context.renderPaymentDashboard();
  assert.equal(ui.node('#payment-review-selected').disabled,false);
  ui.node('#payment-review-selected').click();
  const html=ui.node('#payment-review-content').innerHTML;
  assert.equal(ui.node('#payment-review-dialog').open,true);
  assert.equal((html.match(/data-review-supplier="7"/g)||[]).length,1);
  assert.equal((html.match(/data-review-supplier="8"/g)||[]).length,1);
  const market=html.slice(html.indexOf('data-review-supplier="7"'),html.indexOf('data-review-supplier="8"'));
  assert.ok(market.includes('PR-101') && market.includes('PR-104'));
  ui.node('#payment-clear-selection').click();
  assert.equal(ui.context.selectedPaymentPurchases.size,0);
  assert.equal(ui.node('#payment-review-selected').disabled,true);
});

test('pending invoices default to earliest due date and heading order survives selection refresh', async () => {
  const ui=harness(); await ui.context.loadPayments();
  vm.runInContext(`approvedPaymentPurchases[0].due_date='2030-11-20'; approvedPaymentPurchases[1].due_date='2030-11-18'; approvedPaymentPurchases.push({...approvedPaymentPurchases[0],id:14,reference:'PR-104',due_date:null})`,ui.context);
  ui.context.renderPaymentDashboard();
  const order=()=>[...ui.node('#payment-ledger-rows').innerHTML.matchAll(/data-payment-invoice="(\d+)"/g)].map(m=>Number(m[1]));
  assert.deepEqual(order(),[12,11,14]);
  ui.node('#payment-sort-due').click(); assert.deepEqual(order(),[11,12,14]);
  ui.node('#payment-sort-invoice').click(); assert.deepEqual(order(),[11,12,14]);
  ui.node('#payment-sort-invoice').click(); assert.deepEqual(order(),[14,12,11]);
  ui.context.selectedPaymentPurchases.add(12); ui.context.renderPaymentDashboard();
  assert.deepEqual(order(),[14,12,11]);
  ui.node('#payment-sort-supplier').click(); assert.equal(vm.runInContext('paymentSortField',ui.context),'supplier');
  ui.node('#payment-sort-status').click(); assert.equal(vm.runInContext('paymentSortField',ui.context),'status');
});

test('See all paginates eight invoices and preserves selections across pages', async () => {
  const ui=harness(); await ui.context.loadPayments();
  vm.runInContext(`approvedPaymentPurchases = Array.from({length:19},(_,i)=>({...approvedPaymentPurchases[0],id:100+i,reference:'INV-'+(100+i),due_date:'2030-01-'+String(i+1).padStart(2,'0')}))`,ui.context);
  const rows=()=>[...ui.node('#payment-ledger-rows').innerHTML.matchAll(/data-payment-invoice="(\d+)"/g)].map(m=>Number(m[1]));
  ui.context.renderPaymentDashboard(); assert.equal(rows().length,5);
  assert.equal(ui.node('#pending-invoices-see-all').hidden,false);
  ui.context.state.task='pendingInvoices'; ui.context.renderPaymentDashboard();
  assert.deepEqual(rows(),[100,101,102,103,104,105,106,107]);
  assert.equal(ui.node('#pending-invoices-page').textContent,'Page 1 of 3');
  ui.context.selectedPaymentPurchases.add(100);
  ui.node('#pending-invoices-next').click(); assert.deepEqual(rows(),[108,109,110,111,112,113,114,115]);
  assert.equal(ui.context.selectedPaymentPurchases.has(100),true);
  ui.node('#pending-invoices-next').click(); assert.deepEqual(rows(),[116,117,118]);
  assert.equal(ui.node('#pending-invoices-next').disabled,true);
  ui.node('#payment-search').value='INV-100'; ui.context.renderPaymentDashboard();
  assert.deepEqual(rows(),[100]); assert.equal(ui.node('#pending-invoices-page').textContent,'Page 1 of 1');
  assert.equal(ui.node('#pending-invoices-previous').disabled,true);
});

test('Edit Price paginates eight rows without replacing unsaved price entries', () => {
  const ui=harness();
  const rows=Array.from({length:19},(_,i)=>({hidden:false,input:{value:String(100+i)}}));
  ui.node('#edit-price-rows').tbodyCheckboxes=rows;
  ui.context.updateEditPricePage(); assert.equal(rows.filter(r=>!r.hidden).length,5);
  ui.context.state.task='editPrices'; ui.context.updateEditPricePage();
  assert.equal(rows.filter(r=>!r.hidden).length,8);
  rows[0].input.value='104.50';
  ui.node('#edit-prices-next').click();
  assert.equal(ui.node('#edit-prices-page').textContent,'Page 2 of 3');
  assert.equal(rows[0].hidden,true); assert.equal(rows[8].hidden,false);
  ui.node('#edit-prices-next').click(); assert.equal(rows.filter(r=>!r.hidden).length,3);
  assert.equal(ui.node('#edit-prices-next').disabled,true);
  ui.node('#edit-prices-previous').click(); ui.node('#edit-prices-previous').click();
  assert.equal(rows[0].hidden,false); assert.equal(rows[0].input.value,'104.50');
  for(const id of ['edit-prices-see-all','edit-prices-pagination','edit-prices-back']) assert.ok(indexSource.includes('id="'+id+'"'));
});

test('Edit Price filters supplier and item text before pagination and retains input nodes', () => {
  const ui=harness();
  const rows=Array.from({length:18},(_,i)=>({dataset:{supplierId:i%2?'7':'8',search:'supplier tuna inv-'+i},hidden:false}));
  ui.node('#edit-price-rows').tbodyCheckboxes=rows;
  ui.context.state.task='editPrices';
  ui.node('#edit-price-supplier').value='7'; ui.node('#edit-price-supplier').change();
  assert.equal(rows.filter(r=>!r.hidden).length,8);
  assert.ok(rows.filter(r=>!r.hidden).every(r=>r.dataset.supplierId==='7'));
  assert.equal(ui.node('#edit-prices-page').textContent,'Page 1 of 2');
  ui.node('#edit-price-search').value='inv-17'; ui.node('#edit-price-search').input();
  assert.equal(rows.filter(r=>!r.hidden).length,1); assert.equal(rows[17].hidden,false);
  assert.equal(ui.node('#edit-prices-page').textContent,'Page 1 of 1');
});

test('compact Edit Price keeps three columns without the removed save button', async () => {
  const ui=harness(); await ui.context.loadPayments();
  const html=ui.context.renderEditPriceTable(vm.runInContext('approvedPaymentPurchases',ui.context));
  assert.equal((html.match(/<td>/g)||[]).length,6);
  assert.ok(html.includes('data-original-price="100"') && html.includes('Tuna') && html.includes('PR-101'));
  assert.ok(!indexSource.includes('save-price-changes') && !source.includes("$('#save-price-changes')"));
});

test('Edit Price shows No item inside the table for empty results and hides it when rows match', () => {
  const ui=harness(); ui.context.updateEditPricePage();
  assert.equal(ui.node('#edit-prices-empty').hidden,false);
  assert.match(indexSource, /<tbody id="edit-prices-empty" hidden><tr><td colspan="3" role="status">No item<\/td><\/tr><\/tbody>/);
  ui.node('#edit-price-rows').tbodyCheckboxes=[{hidden:false,dataset:{search:'tuna',supplierId:'7'}}];
  ui.context.updateEditPricePage(); assert.equal(ui.node('#edit-prices-empty').hidden,true);
  ui.node('#edit-price-search').value='no match'; ui.context.updateEditPricePage();
  assert.equal(ui.node('#edit-prices-empty').hidden,false);
});

test('Edit Price identifies each item by its inventory category and keeps the supplier filter', async () => {
  const ui=harness(); await ui.context.loadPayments();
  ui.context.state.bootstrap={items:[{name:'Tuna',category:'raw food'}]};
  const html=ui.context.renderEditPriceTable(vm.runInContext('approvedPaymentPurchases',ui.context));
  assert.match(html, /class="edit-price-name">Tuna<\/span><span class="edit-price-category">raw food<\/span>/);
  assert.ok(!html.includes('class="payment-supplier-name"'));
  assert.match(html, /data-supplier-id="7"/);
  assert.match(indexSource, /<th>Item &amp; category<\/th><th>Old purchase price/);
  assert.ok(ui.node('#edit-price-supplier').innerHTML.includes('&lt;Market&gt;'));
});

test('full Payment History requests eight rows and validates API page size', async () => {
  const ui=harness(); ui.context.state.task='paymentHistory';
  await ui.context.loadPayments(1);
  assert.equal(ui.calls[0][0],'/api/payments?page=1&pageSize=8');
  assert.equal((ui.node('#payments').innerHTML.match(/<tr>/g)||[]).length,9);
  await ui.context.loadPayments(2);
  assert.equal(ui.node('#payments-page').textContent,'Page 2 of 2');
  assert.equal(ui.node('#payments-next').disabled,true);
  const {result,queries}=await getPayments('?page=2&pageSize=8');
  assert.equal(result.body.totalPages,2);
  assert.deepEqual(queries[1][1],[0.05,8,8]);
  for(const size of ['0','9','abc']) assert.equal((await getPayments('?pageSize='+size)).result.status,400);
  assert.match(indexSource, /id="payment-history-see-all"/);
  assert.match(indexSource, /<nav id="payment-history-pagination"[^>]*hidden>/);
});
