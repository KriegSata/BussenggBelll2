const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const code = source.slice(source.indexOf('function batchCode('), source.indexOf('function barChart('));

function harness(role = 'OWNER') {
  const nodes = new Map();
  const calls = [];
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { innerHTML: '', textContent: '' });
    return nodes.get(selector);
  };
  const context = vm.createContext({
    Date: class extends Date { constructor(...args) { super(...(args.length ? args : ['2026-10-21T04:00:00Z'])); } },
    state: { user: { id: `${role}-1`, role } }, oversightRoles: ['OWNER', 'MANAGER'], $: node,
    kg: value => `${value} kg`, escapeHTML: value => String(value ?? '').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    api: async url => {
      calls.push(url);
      return { batches: [{ id: 1, name: '<Shrimp>', reference: 'BATCH-1', created_at: '2026-10-21T02:00:00Z', service: 'LUNCH', display: 4, standby: 3, freezer: 2 }] };
    }
  });
  vm.runInContext(code, context);
  return { context, node, calls };
}

for (const role of ['OWNER', 'MANAGER']) {
  test(`${role} sees dish allocations in separate display, standby and freezer columns`, async () => {
    const ui = harness(role);
    await ui.context.loadDishStatus();
    assert.deepEqual(ui.calls, ['/api/cooked-batches']);
    const html = ui.node('#dish-status-table').innerHTML;
    assert.match(html, /<th>Display<\/th><th>Standby<\/th><th>Freezer<\/th>/);
    assert.match(html, /<td>4 kg<\/td><td>3 kg<\/td><td>2 kg<\/td>/);
    assert.ok(html.includes('&lt;Shrimp&gt;'));
    assert.ok(html.includes('<td>B-0001</td>'));
    assert.ok(!html.includes('BATCH-1'));
    assert.ok(html.includes('LUNCH'));
    assert.match(ui.node('#dish-status-message').textContent, /1 batch shown/);
  });
}

test('other roles cannot load the management dish page', async () => {
  for (const role of ['KITCHEN', 'WAITER', 'ACCOUNTANT']) {
    const ui = harness(role);
    await ui.context.loadDishStatus();
    assert.equal(ui.calls.length, 0);
  }
});

test('failed refresh clears stale allocations and explains missing server routes', async () => {
  const ui = harness();
  await ui.context.loadDishStatus();
  ui.context.api = async () => { throw Object.assign(new Error('API route not found.'), { status: 404 }); };
  await ui.context.loadDishStatus();
  assert.equal(ui.node('#dish-status-table').innerHTML, '');
  assert.match(ui.node('#dish-status-message').textContent, /Restart the Tong server/);
});

test('empty batches and station switches do not display stale dish quantities', async () => {
  const ui = harness();
  ui.context.api = async () => ({ batches: [] });
  await ui.context.loadDishStatus();
  assert.match(ui.node('#dish-status-table').innerHTML, /No cooked batches today/);
  ui.context.api = async () => { ui.context.state.user = { id: 'waiter-1', role: 'WAITER' }; return { batches: [{ name: 'Stale dish' }] }; };
  await ui.context.loadDishStatus();
  assert.ok(!ui.node('#dish-status-table').innerHTML.includes('Stale dish'));
});

 test('short batch codes stay unique and stable as IDs grow', () => {
  const { context } = harness();
  const ids = [1, 2, 35, 36, 1295, 1296, 1679615, 1679616, 2147483647];
  const codes = ids.map(id => context.batchCode(id));
  assert.equal(new Set(codes).size, ids.length);
  assert.equal(context.batchCode(1), 'B-0001');
  assert.equal(context.batchCode(36), 'B-0010');
  assert.equal(context.batchCode(1679616), 'B-10000');
  assert.equal(context.batchCode(36), context.batchCode(36));
});


test('dish status uses Manila midnight and excludes previous and future dates', async () => {
  const ui = harness();
  ui.context.api = async () => ({ batches: [
    { id: 1, name: 'Yesterday', created_at: '2026-10-20T15:59:59Z' },
    { id: 2, name: 'Today start', created_at: '2026-10-20T16:00:00Z' },
    { id: 3, name: 'Today end', created_at: '2026-10-21T15:59:59Z' },
    { id: 4, name: 'Tomorrow', created_at: '2026-10-21T16:00:00Z' }
  ] });
  await ui.context.loadDishStatus();
  const html = ui.node('#dish-status-table').innerHTML;
  assert.ok(html.includes('Today start') && html.includes('Today end'));
  assert.ok(!html.includes('Yesterday') && !html.includes('Tomorrow'));
});

test('open dish status clears yesterday when the Manila date rolls over', async () => {
  const ui = harness();
  await ui.context.loadDishStatus();
  ui.context.state.task = 'dishes';
  ui.context.Date = class extends Date { constructor(...args) { super(...(args.length ? args : ['2026-10-21T16:00:00Z'])); } };
  ui.context.refreshDishStatusDate();
  assert.equal(ui.node('#dish-status-table').innerHTML, '');
  await new Promise(resolve => setImmediate(resolve));
  assert.match(ui.node('#dish-status-table').innerHTML, /No cooked batches today/);
});
