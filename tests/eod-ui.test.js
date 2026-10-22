const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');

function methodHarness() {
  const methods = ['CASH', 'BANK', 'GCASH', 'OTHER', 'NONE'];
  const makeClassList = () => ({ toggle() {} });
  const buttons = methods.map(method => ({ dataset: { eodMethod: method }, selected: 'false', classList: makeClassList(), getAttribute() { return this.selected; }, setAttribute(_name, value) { this.selected = value; } }));
  const panels = Object.fromEntries(methods.map(method => [method, { hidden: true, classList: makeClassList(), input: method === 'NONE' ? null : { disabled: true, required: false } }]));
  const activeInput = { value: '' };
  const fieldset = { hidden: false };
  const context = vm.createContext({
    $$: selector => selector === '[data-eod-method]' ? buttons : [],
    $: (selector, root) => {
      if (selector.startsWith('[data-eod-method-panel=')) return panels[selector.match(/"([A-Z]+)"/)[1]];
      if (selector === '[name]') return root.input;
      if (selector === 'fieldset[data-eod-role="ACCOUNTANT"]') return fieldset;
      if (selector === '#eod-active-payment-method') return activeInput;
      throw new Error(`Unexpected selector ${selector}`);
    }
  });
  vm.runInContext(app.slice(app.indexOf('function updateAccountantPaymentMethods('), app.indexOf('function renderEod(')), context);
  return { context, buttons, panels, activeInput };
}

test('accountant payment type tabs show one total at a time and restore saved selections', () => {
  const ui = methodHarness();
  ui.context.updateAccountantPaymentMethods('BANK');
  assert.equal(ui.panels.CASH.hidden, true);
  assert.equal(ui.panels.CASH.input.disabled, true);
  assert.equal(ui.panels.BANK.hidden, false);
  assert.equal(ui.panels.BANK.input.required, true);
  assert.equal(ui.panels.GCASH.hidden, true);
  ui.buttons[2].setAttribute('aria-selected', 'true');
  ui.buttons[1].setAttribute('aria-selected', 'false');
  ui.context.updateAccountantPaymentMethods();
  assert.equal(ui.panels.BANK.hidden, true);
  assert.equal(ui.panels.GCASH.hidden, false);
  assert.equal(ui.activeInput.value, 'GCASH');
});

test('Waiter has no guest count and Kitchen records reheating destination', () => {
  const waiter = html.match(/<fieldset data-eod-role="WAITER"[\s\S]*?<\/fieldset>/)[0];
  const kitchen = html.match(/<fieldset data-eod-role="KITCHEN"[\s\S]*?<\/fieldset>/)[0];
  assert.doesNotMatch(waiter, /guestCount|Guest count/);
  assert.match(waiter, /name="freezerFoodTaken"/);
  assert.match(waiter, /name="refillDishes"/);
  assert.match(waiter, /name="clockIn"/);
  assert.match(waiter, /name="clockOut"/);
  assert.match(waiter, /name="spoiledFood" type="text"/);
  assert.match(kitchen, /name="spoiledFood" type="text"/);
  assert.doesNotMatch(waiter, /name="spoiledKilos"/);
  assert.doesNotMatch(kitchen, /name="spoiledKilos"/);
  assert.match(kitchen, /name="reheatedFood"/);
  assert.match(kitchen, /name="reheatFor"/);
  assert.match(kitchen, /tomorrow lunch/i);
});

test('Accountant can select Other and enter its total', () => {
  const accountant = html.match(/<fieldset data-eod-role="ACCOUNTANT"[\s\S]*?<\/fieldset>/)[0];
  assert.match(accountant, /data-eod-method="OTHER"/);
  assert.match(accountant, /name="otherTotal"/);
});
