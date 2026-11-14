const {test} = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {dispatch} = require('../src/http-request');
async function fixture(t) {
  const sessions = [];
  const json = async (res, status, body) => { res.writeHead(status, {'content-type':'application/json'}); res.end(JSON.stringify(body)); };
  const db = { async withSession(write, run) { sessions.push(write); await run(); } };
  const server = http.createServer((req,res) => dispatch(req,res,{ready:Promise.resolve(), db, json, bodyOptions:{timeoutMs:250,maxBytes:100}, route:async (req,res) => json(res,200,{body:req.parsedBody})}));
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => {server.closeAllConnections(); server.close(resolve);}));
  return {base:`http://127.0.0.1:${server.address().port}`, sessions};
}
test('an unfinished login body holds no DB session and does not block a valid write', async t => {
  const {base,sessions} = await fixture(t);
  const slow = http.request(`${base}/api/login`, {method:'POST',headers:{'content-length':'50'}});
  slow.on('error',()=>{});
  const completed = new Promise(resolve => slow.on('response',res => {res.resume(); resolve(res.statusCode);}));
  slow.write('{');
  const response = await fetch(`${base}/api/service-logs`,{method:'POST',body:'{}'});
  assert.equal(response.status,200);
  assert.deepEqual(sessions,[true]);
  assert.equal(await completed,408);
  slow.destroy();
  assert.deepEqual(sessions,[true]);
});
test('body size and JSON validation happen before DB access; auth does not use global lock', async t => {
  const {base,sessions} = await fixture(t);
  for (const [body,status] of [['x'.repeat(101),413],['{',400],['null',400],['[]',400]]) {
    const res = await fetch(`${base}/api/login`,{method:'POST',body});
    assert.equal(res.status,status);
  }
  assert.deepEqual(sessions,[]);
  for(const path of ['/api/login','/api/logout']) assert.equal((await fetch(base+path,{method:'POST',body:'{}'})).status,200);
  assert.deepEqual(sessions,[false,false]);
});
