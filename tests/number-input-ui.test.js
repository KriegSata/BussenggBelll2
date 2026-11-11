const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('number fields block arrow stepping while preserving typing and other controls', () => {
  const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  let handler;
  vm.runInNewContext(source.slice(source.lastIndexOf("document.addEventListener('keydown'"), source.indexOf("window.addEventListener('storage'")), {
    document: { addEventListener(_event, callback) { handler = callback; } }
  });
  for (const numeric of [true, false]) {
    for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Backspace', '1', '.']) {
      let prevented = false;
      handler({ key, target: { matches: () => numeric }, preventDefault() { prevented = true; } });
      assert.equal(prevented, numeric && ['ArrowUp', 'ArrowDown'].includes(key));
    }
  }
});
