const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
test('saved handoff confirmation includes all quantities while ordinary entries keep their existing message', () => {
  const code = source.slice(source.indexOf('    const handoffSummary ='), source.indexOf('    const focusTarget =', source.indexOf('    const handoffSummary =')));
  for (const handoff of [null, { releasedKilos: 10, receivedKilos: 9, discrepancyKilos: 1 }]) {
    const messages = [];
    vm.runInNewContext(code, { result: { handoff }, pending: { summary: 'Refill shrimp 9 kg' }, undo: {}, feedback: message => messages.push(message) });
    assert.equal(messages[0], handoff ? 'Saved: Refill shrimp 9 kg. Kitchen released 10 kg; Waiter received 9 kg; discrepancy 1 kg.' : 'Saved: Refill shrimp 9 kg');
  }
});
