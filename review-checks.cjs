const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('src/server.js', 'utf8');
const app = fs.readFileSync('public/app.js', 'utf8');

async function main() {
  const getRoute = source.slice(source.indexOf('    if (req.method === "GET" && pathname === "/api/eod")'), source.indexOf('    if (req.method === "POST" && pathname === "/api/eod")'));
  const getResult = await vm.runInNewContext(`(async () => {${getRoute}})()`, {
    req: { method: 'GET' }, res: {}, pathname: '/api/eod', url: new URL('http://localhost/api/eod?date=2026-11-01&service=ALL'),
    requireUser: async () => ({ id: 'waiter-1', role: 'WAITER' }),
    json: async (_, status, body) => ({ status, body }),
    db: { prepare: () => ({ get: async () => null, all: async () => [{ kilos: 3, reversed: true }] }) }
  });
  assert.equal(getResult.status, 200);
  assert.equal(getResult.body.totals.kilos, 3);
  console.log('CONFIRMED: a reversed 3 kg entry still contributes 3 kg to EOD Recorded quantity.');

  const postRoute = source.slice(source.indexOf('    if (req.method === "POST" && pathname === "/api/eod")'), source.indexOf('    if (req.method === "GET" && pathname === "/api/eod/submissions")'));
  const postResult = await vm.runInNewContext(`(async () => {${postRoute}})()`, {
    req: { method: 'POST', parsedBody: { date: '2026-11-01', service: 'ALL', payload: { clockIn: '99:99', clockOut: '99:99' } } },
    res: {}, pathname: '/api/eod', requireUser: async () => ({ id: 'waiter-1', role: 'WAITER' }),
    json: async (_, status, body) => ({ status, body }), now: () => new Date().toISOString(), audit: async () => {},
    db: { prepare: sql => ({ all: async () => [], get: async () => sql.startsWith('INSERT') ? { id: 1 } : null }) }
  });
  assert.equal(postResult.status, 201);
  console.log('CONFIRMED: EOD API accepts impossible attendance times 99:99 and returns 201.');

  const loadSource = app.slice(app.indexOf('async function loadEod()'), app.indexOf('async function submitEod('));
  const nodes = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { value: '', textContent: '', hidden: false });
    return nodes.get(selector);
  };
  node('#eod-date').value = '2026-11-01';
  node('#eod-service').value = 'LUNCH';
  let resolveRequest;
  let rendered;
  const context = {
    state: { user: { id: 'waiter-1', role: 'WAITER' } }, $: node,
    api: () => new Promise(resolve => { resolveRequest = resolve; }),
    renderEod: report => { rendered = report; node('#eod-submit-form').hidden = false; }
  };
  vm.runInNewContext(loadSource, context);
  const loading = context.loadEod();
  node('#eod-date').value = '2026-11-02';
  resolveRequest({ date: '2026-11-01', service: 'LUNCH', totals: { count: 1 } });
  await loading;
  assert.equal(rendered.date, '2026-11-01');
  assert.equal(node('#eod-date').value, '2026-11-02');
  assert.equal(node('#eod-submit-form').hidden, false);
  console.log('CONFIRMED: an in-flight EOD response renders the old date after the selected date changes; submission reads the new date.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
