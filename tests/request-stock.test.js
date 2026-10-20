const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const code = source.slice(source.indexOf('const requestMoney ='), source.indexOf('function populateStockOptions('));
function harness(rows = [], role = 'MANAGER') {
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { textContent: '', innerHTML: '' });
    return nodes.get(selector);
  };
  const elements = rows.map(row => ({ dataset: { stockItem: row.stockItemId }, fields: {
    '.request-description': { value: row.description || '' },
    '.request-price': { value: String(row.unitPrice ?? ''), setAttribute() {} },
    '.request-quantity': { value: String(row.quantity ?? ''), setAttribute() {} },
    '.request-quantity-error': {}, '.request-price-error': {}, '.request-line-total': {}
  } }));
  const context = vm.createContext({
    state: { user: { role }, bootstrap: { items: [{ id: 1, name: '<Shrimp>', category: 'raw food', unit: 'kg', recentPrice: 12.34 }, { id: 2, name: 'Rice', unit: 'bag', usualPrice: 25 }] } },
    oversightRoles: ['MANAGER', 'OWNER'],
    $: (selector, root) => root ? root.fields[selector] : node(selector),
    $$: () => elements,
    escapeHTML: value => String(value).replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  });
  vm.runInContext(code, context);
  return { context, node, elements };
}

test('manual request quantities reject blanks, decimals, signs, exponent notation and unsafe numbers', () => {
  const { context } = harness();
  for (const quantity of ['', ' ', '0', '-1', '1.5', '+1', '1e2', 'NaN', '9007199254740992']) {
    assert.equal(context.requestLine({ quantity, unitPrice: '10' }).validQuantity, false, quantity);
  }
  assert.equal(context.requestLine({ quantity: '12', unitPrice: '0' }).cents, 0);
  for (const unitPrice of ['', '-1', '1.234', 'Infinity', '1e3', '100000000000000']) {
    assert.equal(context.requestLine({ quantity: '1', unitPrice }).validPrice, false, unitPrice);
  }
});

test('line totals and summary use cents, include free items, and retain every submitted row', () => {
  const ui = harness([{ stockItemId: 1, quantity: '3', unitPrice: '0.10', description: 'Fresh' }, { stockItemId: 2, quantity: '2', unitPrice: '0' }]);
  ui.context.updateRequestSummary();
  assert.equal(ui.elements[0].fields['.request-line-total'].textContent, '₱0.30');
  assert.match(ui.node('#request-form .entry-summary').textContent, /2 item rows.*Total quantity: 5.*₱0.30/);
  const items = JSON.parse(JSON.stringify(ui.context.requestItemsPayload()));
  assert.deepEqual(items, [{ stockItemId: 1, description: 'Fresh', unitPrice: 0.1, kilos: 3 }, { stockItemId: 2, description: '', unitPrice: 0, kilos: 2 }]);
});

test('invalid rows show errors and block submission; removing the last row cannot submit an empty request', () => {
  const ui = harness([{ stockItemId: 1, quantity: '', unitPrice: '10' }]);
  ui.context.updateRequestSummary();
  assert.match(ui.elements[0].fields['.request-quantity-error'].textContent, /positive whole/);
  assert.match(ui.node('#request-form .entry-summary').textContent, /Overall cost: —/);
  assert.throws(() => ui.context.requestItemsPayload(), /positive whole/);
  assert.throws(() => harness().context.requestItemsPayload(), /at least one/);
  assert.throws(() => harness([{ stockItemId: 1, quantity: '9007199254740991', unitPrice: '1' }]).context.requestItemsPayload(), /safe line total/);
});

test('request rows escape item text, prefill latest prices, and use manual inputs without dropdowns or spinners', () => {
  const ui = harness();
  ui.context.renderRequestRows([{ stockItemId: 1 }, { stockItemId: 2, unitPrice: '0', quantity: '2' }]);
  const markup = ui.node('#request-items').innerHTML;
  assert.ok(markup.includes('&lt;Shrimp&gt;'));
  assert.ok(markup.includes('value="12.34"'));
  assert.ok(markup.includes('value="0"'));
  assert.ok(markup.includes('type="text" inputmode="numeric"'));
  assert.ok(!/<select|type="number"/.test(markup));
  ui.context.renderRequestRows([]);
  assert.match(ui.node('#request-items').innerHTML, /No items added/);
});

for (const role of ['KITCHEN', 'ACCOUNTANT', 'WAITER']) {
  test(`${role} cannot construct a stock request`, () => {
    assert.throws(() => harness([{ stockItemId: 1, quantity: '1', unitPrice: '10' }], role).context.requestItemsPayload(), /Only Manager or Owner/);
  });
}

const serverSource = fs.readFileSync(path.join(__dirname, '../src/server.js'), 'utf8');
const route = serverSource.slice(serverSource.indexOf('    if (req.method === "POST" && pathname === "/api/requests")'), serverSource.indexOf('    if (req.method === "GET" && pathname === "/api/requests")'));
async function submit(items, role = 'MANAGER') {
  const writes = [];
  const context = {
    req: { method: 'POST', parsedBody: { items, totalCost: 1 } }, res: {}, pathname: '/api/requests',
    requireUser: async (_req, _res, roles) => roles.includes(role) ? { id: 'test-user' } : null,
    listInventory: async () => [{ id: 1, name: 'Shrimp', category: 'raw food', unit: 'kg', recentPrice: 20 }],
    tracksStock: () => true, nextReference: () => 'RF-TEST', now: () => '2026-10-20', audit: async () => {},
    json: async (_res, status, body) => ({ status, body }),
    db: { exec: async () => {}, prepare: sql => ({
      run: async (...args) => { writes.push({ sql, args }); return { lastInsertRowid: 42 }; },
      get: async () => ({ id: 42, reference: 'RF-TEST' })
    }) }
  };
  const result = await vm.runInNewContext(`(async () => {${route}})()`, context);
  return { result, writes };
}

test('server recomputes cost and persists edited row values instead of trusting client totals', async () => {
  const { result, writes } = await submit([{ stockItemId: 1, kilos: 3, unitPrice: 12.34, description: 'Fresh' }]);
  assert.equal(result.status, 201);
  assert.equal(result.body.request.totalCost, 37.02);
  assert.equal(result.body.request.totalQuantity, 3);
  assert.deepEqual(writes[1].args, [42, 1, 3, 12.34, 'Fresh', 'kg']);
  const fallback = await submit([{ stockItemId: 1, kilos: 2 }]);
  assert.equal(fallback.result.body.request.totalCost, 40);
});

test('server rejects invalid quantities, prices, duplicate rows and oversized descriptions before writes', async () => {
  const base = { stockItemId: 1, kilos: 1, unitPrice: 10 };
  const invalid = [[], [null], [base, base], [{ ...base, stockItemId: 99 }], [{ ...base, description: 'x'.repeat(501) }]];
  for (const kilos of ['', null, false, 0, -1, 0.5, '1e2', Number.MAX_SAFE_INTEGER + 1]) invalid.push([{ ...base, kilos }]);
  for (const unitPrice of ['', null, false, -1, 0.001, 'NaN', 1e14]) invalid.push([{ ...base, unitPrice }]);
  for (const items of invalid) {
    const { result, writes } = await submit(items);
    assert.equal(result.status, 400, JSON.stringify(items));
    assert.equal(writes.length, 0);
  }
  for (const role of ['KITCHEN', 'ACCOUNTANT', 'WAITER']) assert.equal((await submit([base], role)).writes.length, 0);
});
