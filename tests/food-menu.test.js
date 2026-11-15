const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { foodMenu, installFoodMenu } = require('../src/food-menu');

function database(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const source = fs.readFileSync(path.join(__dirname, '../src/database/schema.sql'), 'utf8');
  const schema = source.replaceAll('DEFAULT now()', 'DEFAULT CURRENT_TIMESTAMP').replaceAll('SERIAL PRIMARY KEY', 'INTEGER PRIMARY KEY AUTOINCREMENT').replaceAll('TIMESTAMPTZ', 'TEXT').replaceAll('DOUBLE PRECISION', 'REAL').replaceAll('ADD COLUMN IF NOT EXISTS', 'ADD COLUMN').replaceAll('id::text', 'CAST(id AS TEXT)');
  sqlite.exec(schema.replaceAll("'{}'::jsonb", "'{}'"));
  sqlite.exec(`INSERT INTO stock_items (id, name, category, on_hand, reserved, freezer) VALUES
    (1, 'Shrimp', 'raw food', 30, 2, 0), (2, 'Fish', 'raw food', 15, 10, 0),
    (3, 'Vegetables', 'raw food', 25, 0, 0), (4, 'Humba men', 'raw food', 18, 0, 12),
    (5, 'Fried Chicken', 'raw food', 0, 0, 0);`);
  const db = {
    withSession: async (_write, fn) => fn(), exec: async sql => sqlite.exec(sql),
    prepare: sql => ({ get: async (...args) => sqlite.prepare(sql).get(...args), run: async (...args) => sqlite.prepare(sql).run(...args) })
  };
  return { sqlite, db };
}

test('the 20-item prepared menu is separate from raw stock and preserves raw quantities and IDs', async t => {
  const { sqlite, db } = database(t);
  const before = sqlite.prepare('SELECT * FROM stock_items WHERE id IN (1,2,3)').all();
  await installFoodMenu(db);
  const dishes = sqlite.prepare("SELECT s.* FROM stock_items s JOIN inventory_preferences p ON p.stock_item_id = s.id WHERE s.item_type = 'DISH' AND p.removed = 0 ORDER BY p.sort_order").all();
  assert.deepEqual(dishes.map(dish => dish.name), foodMenu);
  assert.equal(dishes.length, 20);
  assert.deepEqual(sqlite.prepare('SELECT * FROM stock_items WHERE id IN (1,2,3)').all(), before);
  assert.equal(sqlite.prepare("SELECT id FROM stock_items WHERE name = 'Fried Chicken'").get().id, 5);
  assert.equal(sqlite.prepare('SELECT removed FROM inventory_preferences WHERE stock_item_id = 4').get().removed, 1);
  assert.equal(sqlite.prepare('SELECT freezer FROM stock_items WHERE id = 4').get().freezer, 12);
  assert.ok(foodMenu.includes('Monggo Soup') && foodMenu.includes('Mongo Soup (1 Kilo)'));
});

test('startup does not overwrite later menu edits or restore removed dishes again', async t => {
  const { sqlite, db } = database(t);
  await installFoodMenu(db);
  sqlite.exec("UPDATE stock_items SET name = 'Updated Chicken' WHERE id = 5; UPDATE inventory_preferences SET removed = 1 WHERE stock_item_id = 5;");
  await installFoodMenu(db);
  assert.equal(sqlite.prepare('SELECT name FROM stock_items WHERE id = 5').get().name, 'Updated Chicken');
  assert.equal(sqlite.prepare('SELECT removed FROM inventory_preferences WHERE stock_item_id = 5').get().removed, 1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM stock_items WHERE item_type = 'DISH'").get().count, 21);
});
