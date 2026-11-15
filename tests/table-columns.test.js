const test = require('node:test');
const assert = require('node:assert/strict');
const { compareColumnValues } = require('../public/table-columns');

test('overview keeps reorder rows first for either heading direction without changing other tables', () => {
  const source = require('node:fs').readFileSync(require.resolve('../public/table-columns'), 'utf8');
  const sort = require('node:vm').runInNewContext('(' + source.slice(source.indexOf('function sort(table'), source.indexOf('  function enhance(table)')).trim() + ')', { compareColumnValues });
  for (const overview of [true, false]) for (const direction of [1, -1]) {
    const row = (name, low) => ({ cells: [{ colSpan: 1, textContent: name, querySelector: () => null }], classList: { contains: () => low } });
    const body = { rows: [row('A available', false), row('Z reorder', true), row('B reorder', true)], append(row) { this.rows.splice(this.rows.indexOf(row), 1); this.rows.push(row); } };
    sort({ tBodies: [body], closest: () => overview }, { column: 0, direction, labels: ['Item'] });
    assert.deepEqual(body.rows.map(row => row.cells[0].textContent), overview
      ? direction === 1 ? ['B reorder', 'Z reorder', 'A available'] : ['Z reorder', 'B reorder', 'A available']
      : direction === 1 ? ['A available', 'B reorder', 'Z reorder'] : ['Z reorder', 'B reorder', 'A available']);
  }
});

test('column sorting compares quantities and currency numerically in both directions', () => {
  const sort = (rows,direction=1) => [...rows].sort((a,b) => compareColumnValues(a,b,direction));
  assert.deepEqual(sort(['10 kg','2 kg','0 kg']),['0 kg','2 kg','10 kg']);
  assert.deepEqual(sort(['₱1,200.00','₱90.00','₱350.00']),['₱90.00','₱350.00','₱1,200.00']);
  assert.deepEqual(sort(['10','2','0'],-1),['10','2','0']);
  assert.ok(compareColumnValues('INV-2','INV-10') < 0);
});

test('missing values stay last and equal values retain their order', () => {
  for (const direction of [1,-1]) {
    assert.ok(compareColumnValues('—','0',direction) > 0);
    assert.ok(compareColumnValues('Not applicable','10 kg',direction) > 0);
  }
  assert.equal(compareColumnValues(null,''),0);
  assert.equal(compareColumnValues('Shrimp','shrimp'),0);
});

test('date sorting uses chronological order and preserves times within the same day', () => {
  assert.ok(compareColumnValues('Nov 16, 2026','Dec 1, 2026',1,'date') < 0);
  assert.ok(compareColumnValues('2026-11-16T09:00:00+08:00','2026-11-16T17:00:00+08:00',1,'date') < 0);
  assert.ok(compareColumnValues('2026-11-16 Overdue','2026-11-17',1,'date') < 0);
});
