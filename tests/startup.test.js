const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const source = fs.readFileSync(path.join(__dirname, '../src/server.js'), 'utf8');
const startup = source.slice(source.indexOf('if (require.main === module)'), source.lastIndexOf('module.exports'));

test('occupied startup port prints a useful message and closes PostgreSQL connections', async () => {
  const mainModule = {};
  const server = new EventEmitter();
  const errors = [];
  let closed = false;
  const processState = { env: {} };
  server.listen = () => { server.emit('error', Object.assign(new Error('address already in use'), { code: 'EADDRINUSE' })); };
  await vm.runInNewContext(startup, {
    require: { main: mainModule }, module: mainModule, server, ready: Promise.resolve(), PORT: 3001,
    db: { close: async () => { closed = true; } }, process: processState,
    console: { error: message => errors.push(message), log: () => {} }
  });
  assert.match(errors[0], /Port 3001 is already in use/);
  assert.match(errors[0], /Ctrl\+C/);
  assert.equal(closed, true);
  assert.equal(processState.exitCode, 1);
});

test('successful startup keeps the database open and removes its temporary bind error listener', async () => {
  const mainModule = {};
  const server = new EventEmitter();
  const logs = [];
  server.listen = (_, callback) => callback();
  await vm.runInNewContext(startup, {
    require: { main: mainModule }, module: mainModule, server, ready: Promise.resolve(), PORT: 3001,
    db: { close: async () => assert.fail('Database should remain open') }, process: { env: {} },
    console: { error: () => assert.fail('Startup should succeed'), log: message => logs.push(message) }
  });
  assert.match(logs[0], /localhost:3001/);
  assert.equal(server.listenerCount('error'), 0);
});
