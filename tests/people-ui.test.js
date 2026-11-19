const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const start = source.indexOf('const personRoleNames =');
const code = source.slice(start, source.indexOf("$('#retry-start')", start));

function harness(canManage = true) {
  const nodes = new Map();
  const fields = new Map();
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {
      value: '', hidden: true, textContent: '', innerHTML: '',
      setAttribute() {}, focus() {},
      addEventListener(event, handler) { this[event] = handler; }
    });
    return nodes.get(selector);
  };
  node('#person-form').elements = { namedItem(name) {
    if (!fields.has(name)) fields.set(name, { value: '', focus() {} });
    return fields.get(name);
  } };
  node('#person-form').reset = () => fields.forEach(field => { field.value = ''; });
  const changes = [], confirmations = [];
  const context = vm.createContext({
    $: node, $$: () => [], state: { user: { id: 'owner-1', role: 'OWNER' }, busy: false },
    oversightRoles: ['OWNER', 'MANAGER'], escapeHTML: String,
    api: async () => ({ people: [{ id: 7, userId: 'USR-7', fullName: 'Juan Cruz', username: 'juan', role: 'KITCHEN', canManage }], roles: ['KITCHEN'] }),
    confirmAction: async (message, label) => { confirmations.push({ message, label }); return true; }
  });
  vm.runInContext(code, context);
  context.savePerson = async body => { changes.push(body); };
  const edit = () => node('#people-list').click({ target: { closest: () => ({ dataset: { personEdit: '7' } }) } });
  return { node, context, changes, confirmations, edit };
}

test('Delete User is available in the form only after editing and clears with the form', async () => {
  const ui = harness();
  await ui.context.loadPeople();
  assert.doesNotMatch(ui.node('#people-list').innerHTML, /data-person-delete/);
  assert.equal(ui.node('#person-delete').hidden, true);
  await ui.node('#person-delete').click();
  assert.equal(ui.confirmations.length, 0);
  await ui.edit();
  assert.equal(ui.node('#person-delete').hidden, false);
  await ui.node('#person-delete').click();
  assert.equal(ui.confirmations[0].label, 'Delete User');
  assert.equal(ui.changes[0].action, 'delete');
  assert.equal(ui.changes[0].id, 7);
  ui.context.resetPersonForm();
  assert.equal(ui.node('#person-delete').hidden, true);
});

test('Delete User respects permissions and canceled confirmation', async () => {
  const restricted = harness(false);
  await restricted.context.loadPeople();
  await restricted.edit();
  assert.equal(restricted.node('#person-delete').hidden, true);
  const ui = harness();
  await ui.context.loadPeople();
  await ui.edit();
  ui.context.confirmAction = async () => false;
  await ui.node('#person-delete').click();
  assert.equal(ui.changes.length, 0);
});

 test('People pagination limits rows, navigates, and clamps after records shrink', async () => {
  const ui = harness();
  let people = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, userId: `USR-${i + 1}`, fullName: `Person ${i + 1}`, username: `login${i + 1}`, role: 'KITCHEN', canManage: true }));
  ui.context.api = async () => ({ people, roles: ['KITCHEN'] });
  await ui.context.loadPeople();
  assert.equal((ui.node('#people-list').innerHTML.match(/data-person-edit=/g) || []).length, 5);
  assert.doesNotMatch(ui.node('#people-list').innerHTML, /Username|login1/);
  assert.equal(ui.node('#people-previous').disabled, true);
  ui.node('#people-next').click();
  assert.match(ui.node('#people-page-status').textContent, /Page 2 of 3/);
  assert.match(ui.node('#people-list').innerHTML, /Person 6/);
  ui.node('#people-next').click();
  assert.equal((ui.node('#people-list').innerHTML.match(/data-person-edit=/g) || []).length, 2);
  assert.equal(ui.node('#people-next').disabled, true);
  people = people.slice(0, 5);
  await ui.context.loadPeople();
  assert.match(ui.node('#people-page-status').textContent, /Page 1 of 1/);
  people = [];
  await ui.context.loadPeople();
  assert.equal(ui.node('#people-pagination').hidden, true);
  assert.match(ui.node('#people-list').innerHTML, /No people yet/);
});
