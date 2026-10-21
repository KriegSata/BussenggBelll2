const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('page actions share the Overview header row and only appear on their own page', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  const header = html.slice(html.indexOf('<div class="workspace-heading">'), html.indexOf('<section class="view"'));
  const code = source.match(/\$\$\('\[data-page-action\]'\)\.forEach\(button => \{[\s\S]*?\n  \}\);/)[0];
  for (const role of ['ACCOUNTANT', 'MANAGER']) {
    for (const task of ['overview', 'reports', 'payments']) {
      const buttons = [...header.matchAll(/<button data-page-action="([^"]+)"[^>]*id="([^"]+)"/g)].map(match => ({ dataset: { pageAction: match[1] }, id: match[2] }));
      assert.equal(buttons.length, 7);
      vm.runInNewContext(code, { $$: () => buttons, task, state: { user: { role } } });
      for (const button of buttons) {
        assert.equal(button.hidden, button.dataset.pageAction !== task || (button.id === 'toggle-payment-form' && role !== 'ACCOUNTANT'));
      }
    }
  }
});
