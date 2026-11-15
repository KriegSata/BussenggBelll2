const { tracksStock } = require('./inventory');
const { randomUUID } = require('node:crypto');
const categories = ['CLEANING', 'PACKAGING', 'FUEL', 'OTHER'];
const managers = ['OWNER', 'MANAGER'];
const kitchenStaff = ['KITCHEN', ...managers];
const catalog = [
  ['Alcohol', 'OTHER', 'gal', 435],
  ['Dish liquid', 'CLEANING', 'bottle', 99.50],
  ['Downy', 'CLEANING', 'pack', 69.50],
  ['Garbage bag', 'PACKAGING', 'roll', 124],
  ['Gasul', 'FUEL', 'kg', 50],
  ['Plastic bag (L)', 'PACKAGING', 'pack', 246],
  ['Plastic gloves', 'PACKAGING', 'pack', 71.10],
  ['Plastic bag (M)', 'PACKAGING', 'unit', 0],
  ['Powder', 'OTHER', 'pack', 40.40],
  ['Zonrox', 'CLEANING', 'unit', 0],
  ['Uling', 'FUEL', 'sack', 450]
];
// Temporary grocery defaults from the workbook. Meat, seafood, fresh produce and aromatics
// stay in the raw-food workflow; these entries use generic units until the owner confirms them.
const groceryDefaults = [
  'All-purpose cream (Nestle cream)', 'B.B. twin pack', 'Boiled eggs', 'Eggs',
  'All-purpose flour', 'Baking powder', 'Banana blossoms (dried)', 'Bread crumbs', 'Chicharon',
  'Cornstarch', 'Crispy fry', 'Glutinous rice', 'Mongo beans', 'Pancit canton', 'Peanut', 'Pilit',
  'Kinugay', 'Vanilla', 'Coco mama', 'Coconut', 'Coconut cream', 'Coconut milk',
  'Cream style corn', 'Pineapple juice / softdrink', 'BBQ powder', 'Coconut vinegar', 'Fish sauce',
  'Garlic mayo dip', 'Patis', 'Spicy vinegar dip', 'Tausi', 'Tomato paste', 'Tomato sauce',
  'Bay leaves', 'Black pepper', 'Cheese powder', 'Chicken powder', 'Food coloring',
  'Garlic powder', 'Paprika', 'Sinigang mix', 'White pepper', 'Cooking oil',
  'Chicken stock', 'Pork stock', 'Seafood stock', 'Butter', 'Cheese', 'Gulaman (Green)',
  'Gulaman (White)', 'Tanghon', 'Brown sugar', 'White sugar', 'Condensed milk',
  'Evaporated milk', 'Nestle iced tea', 'Whole kernel corn', 'Ketchup', 'Oyster sauce',
  'Soy sauce', 'Vinegar', 'Chicken cubes', 'Ginisang mix', 'Magic sarap', 'Salt', 'Vitsin',
  'Sesame oil'
].map(name => [name, 'OTHER', 'unit*', 0]);
catalog.push(...groceryDefaults);

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const quantityColumns = `id, name, category, unit, usual_price AS "usualPrice", reorder_point AS "reorderPoint",
  storeroom_on_hand AS "storeroomOnHand", kitchen_on_hand AS "kitchenOnHand"`;

async function installCatalog(db) {
  for (const [name, category, unit, price] of catalog) {
    await db.prepare(`INSERT INTO kitchen_supply_items (name, category, unit, usual_price)
      VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`).run(name, category, unit, price);
  }
}

async function listKitchenSupplies(db) {
  const items = await db.prepare(`SELECT *, usual_price AS "usualPrice", reorder_point AS "reorderPoint",
      storeroom_on_hand AS "storeroomOnHand", kitchen_on_hand AS "kitchenOnHand"
    FROM kitchen_supply_items ORDER BY category, name`).all();
  const movements = await db.prepare(`SELECT MIN(m.id) AS id, m.batch_reference AS "batchReference", m.action, m.note, m.created_at AS "createdAt",
      COALESCE(NULLIF(p.full_name, ''), u.name) AS "actorName", json_agg(json_build_object('name', i.name, 'quantity', m.quantity, 'unit', m.unit) ORDER BY i.name) AS items
    FROM kitchen_supply_movements m
    JOIN kitchen_supply_items i ON i.id = m.supply_item_id
    JOIN users u ON u.id = m.actor_id
    LEFT JOIN people_accounts p ON p.user_id = u.id
    GROUP BY COALESCE(m.batch_reference, 'movement-' || m.id), m.batch_reference, m.action, m.note, m.created_at, u.name, p.full_name
    ORDER BY MAX(m.id) DESC LIMIT 100`).all();
  for (const movement of movements) if (typeof movement.items === 'string') movement.items = JSON.parse(movement.items);
  return { items, movements };
}

async function changeKitchenSupplyBatch(db, user, body, audit, now) {
  if (!kitchenStaff.includes(user.role)) throw fail('Kitchen stock is available to Kitchen, Owner and Manager only.', 403);
  const action = String(body.action || '').toUpperCase();
  if (!['ISSUE', 'RETURN', 'RECEIVE'].includes(action)) throw fail('Choose Pulled Out, Returned, or Restocked.');
  if (action === 'RECEIVE' && !managers.includes(user.role)) throw fail('Only Owner and Manager can restock kitchen supplies.', 403);
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 100) throw fail('Add at least one supply item.');
  if (body.note !== undefined && typeof body.note !== 'string') throw fail('The note must be text.');
  const note = String(body.note || '').trim();
  if (note.length > 500) throw fail('The note must be 500 characters or fewer.');
  if (action === 'RECEIVE' && !note) throw fail('A note is required for a restock.');
  const requested = new Map();
  for (const line of body.items) {
    if (!line || typeof line !== 'object' || Array.isArray(line)) throw fail('Choose a valid kitchen supply.');
    if (typeof line.itemId === 'boolean') throw fail('Choose a valid kitchen supply.');
    const id = Number(line.itemId), quantity = parseQuantity(line.quantity);
    if (!Number.isSafeInteger(id) || id <= 0) throw fail('Choose a valid kitchen supply.');
    requested.set(id, (requested.get(id) || 0) + quantity);
  }
  const stocks = [];
  for (const id of [...requested.keys()].sort((a, b) => a - b)) {
    const item = await db.prepare('SELECT * FROM kitchen_supply_items WHERE id = ? FOR UPDATE').get(id);
    if (!item) throw fail('A selected supply could not be found.', 404);
    const quantity = requested.get(id);
    const storeroomDelta = action === 'ISSUE' ? -quantity : quantity;
    const kitchenDelta = action === 'ISSUE' ? quantity : action === 'RETURN' ? -quantity : 0;
    const storeroomOnHand = Number(item.storeroom_on_hand) + storeroomDelta;
    const kitchenOnHand = Number(item.kitchen_on_hand) + kitchenDelta;
    if (storeroomOnHand < -1e-9) throw fail(`Not enough ${item.name} in the storeroom.`, 409);
    if (kitchenOnHand < -1e-9) throw fail(`Not enough ${item.name} in the kitchen to return.`, 409);
    if (storeroomOnHand > 1000000 || kitchenOnHand > 1000000) throw fail('A balance cannot exceed 1,000,000.');
    stocks.push({ item, quantity, storeroomDelta, kitchenDelta, storeroomOnHand, kitchenOnHand });
  }
  const batchReference = `SUPPLY-${randomUUID()}`;
  const timestamp = now();
  const movements = [];
  for (const entry of stocks) {
    const { item, quantity, storeroomDelta, kitchenDelta, storeroomOnHand, kitchenOnHand } = entry;
    await db.prepare('UPDATE kitchen_supply_items SET storeroom_on_hand = ?, kitchen_on_hand = ? WHERE id = ?').run(storeroomOnHand, kitchenOnHand, item.id);
    const saved = await db.prepare(`INSERT INTO kitchen_supply_movements
      (supply_item_id, action, quantity, unit, storeroom_delta, kitchen_delta, actor_id, note, batch_reference, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`).run(item.id, action, quantity, item.unit, storeroomDelta, kitchenDelta, user.id, note, batchReference, timestamp);
    movements.push({ id: item.id, name: item.name, quantity, unit: item.unit, movementId: saved.id });
  }
  await audit(user, `KITCHEN_SUPPLY_${action}_BATCH`, 'kitchen_supply_batch', batchReference, { action, note, items: movements });
  return { batchReference, items: movements };
}

function parseQuantity(value) {
  if (value === '' || value === null || typeof value === 'boolean') throw fail('Enter a valid quantity.');
  const quantity = Number(value);
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000 ||
      Math.abs(quantity * 1000 - Math.round(quantity * 1000)) > 1e-7) {
    throw fail('Quantity must be greater than zero, no more than 1,000,000, and use at most 3 decimal places.');
  }
  return Math.round(quantity * 1000) / 1000;
}

async function changeKitchenSupply(db, user, body, audit, now) {
  if (!kitchenStaff.includes(user.role)) throw fail('Kitchen stock is available to Kitchen, Owner and Manager only.', 403);
  const action = String(body.action || '').toUpperCase();

  if (action === 'ADD') {
    if (!managers.includes(user.role)) throw fail('Only Owner and Manager can add kitchen supplies.', 403);
    const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
    const category = typeof body.category === 'string' ? body.category.toUpperCase() : '';
    const unit = typeof body.unit === 'string' ? body.unit.trim() : '';
    const usualPrice = typeof body.usualPrice === 'boolean' ? NaN : Number(body.usualPrice);
    const reorderPoint = body.reorderPoint === undefined || body.reorderPoint === '' ? 0 :
      typeof body.reorderPoint === 'boolean' ? NaN : Number(body.reorderPoint);
    if (!name || name.length > 100 || !tracksStock(name) || !categories.includes(category) || !unit || unit.length > 20 ||
        body.usualPrice === '' || !Number.isFinite(usualPrice) || usualPrice < 0 || usualPrice >= 1e14 ||
        Math.abs(usualPrice * 100 - Math.round(usualPrice * 100)) > 1e-7 ||
        !Number.isFinite(reorderPoint) || reorderPoint < 0 || reorderPoint > 1000000 ||
        Math.abs(reorderPoint * 1000 - Math.round(reorderPoint * 1000)) > 1e-7) {
      throw fail('Enter a name, category, unit, and valid nonnegative price and reorder point.');
    }
    const foodStock = await db.prepare('SELECT id FROM stock_items WHERE lower(name) = lower(?)').get(name);
    if (foodStock) throw fail('That item is already in food inventory. Use its existing stock and cooking workflow instead.', 409);
    const duplicate = await db.prepare('SELECT id FROM kitchen_supply_items WHERE lower(name) = lower(?)').get(name);
    if (duplicate) throw fail('That kitchen supply already exists.', 409);
    const result = await db.prepare(`INSERT INTO kitchen_supply_items (name, category, unit, usual_price, reorder_point)
      VALUES (?, ?, ?, ?, ?) RETURNING id`).run(name, category, unit, usualPrice, reorderPoint);
    await audit(user, 'KITCHEN_SUPPLY_ADDED', 'kitchen_supply_item', result.id, { name, category, unit, usualPrice, reorderPoint });
    return { item: await db.prepare(`SELECT ${quantityColumns} FROM kitchen_supply_items WHERE id = ?`).get(result.id) };
  }

  if (!['RECEIVE', 'ISSUE', 'RETURN', 'USE', 'WASTE'].includes(action)) throw fail('Choose a valid kitchen stock action.');
  if (action === 'RECEIVE' && !managers.includes(user.role)) throw fail('Only Owner and Manager can receive supplies into the storeroom.', 403);
  if (typeof body.itemId === 'boolean') throw fail('Choose a valid kitchen supply.');
  const id = Number(body.itemId);
  if (!Number.isSafeInteger(id) || id <= 0) throw fail('Choose a valid kitchen supply.');
  const item = await db.prepare('SELECT * FROM kitchen_supply_items WHERE id = ? FOR UPDATE').get(id);
  if (!item) throw fail('Kitchen supply not found.', 404);
  const quantity = parseQuantity(body.quantity);
  if (body.note !== undefined && typeof body.note !== 'string') throw fail('The note must be text.');
  const note = String(body.note || '').trim();
  if (note.length > 500) throw fail('The note must be 500 characters or fewer.');
  if (['RECEIVE', 'WASTE'].includes(action) && !note) throw fail(`A note is required for ${action === 'RECEIVE' ? 'a restock' : 'waste'}.`);

  let storeroomDelta = 0, kitchenDelta = 0;
  if (action === 'RECEIVE') storeroomDelta = quantity;
  if (action === 'ISSUE') { storeroomDelta = -quantity; kitchenDelta = quantity; }
  if (action === 'RETURN') { storeroomDelta = quantity; kitchenDelta = -quantity; }
  if (action === 'USE' || action === 'WASTE') kitchenDelta = -quantity;

  const storeroomOnHand = Number(item.storeroom_on_hand) + storeroomDelta;
  const kitchenOnHand = Number(item.kitchen_on_hand) + kitchenDelta;
  if (storeroomOnHand < -1e-9) throw fail('There is not enough supply in the storeroom.', 409);
  if (kitchenOnHand < -1e-9) throw fail(`Quantity exceeds the supply currently in the kitchen.`, 409);
  if (storeroomOnHand > 1000000 || kitchenOnHand > 1000000) throw fail('A balance cannot exceed 1,000,000.', 400);

  await db.prepare(`UPDATE kitchen_supply_items SET storeroom_on_hand = ?, kitchen_on_hand = ? WHERE id = ?`)
    .run(storeroomOnHand, kitchenOnHand, item.id);
  const movement = await db.prepare(`INSERT INTO kitchen_supply_movements
    (supply_item_id, action, quantity, unit, storeroom_delta, kitchen_delta, actor_id, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
    .run(item.id, action, quantity, item.unit, storeroomDelta, kitchenDelta, user.id, note, now());
  await audit(user, `KITCHEN_SUPPLY_${action}`, 'kitchen_supply_movement', movement.id, {
    itemId: item.id, name: item.name, quantity, unit: item.unit, storeroomOnHand, kitchenOnHand, note
  });
  return {
    movementId: movement.id,
    item: await db.prepare(`SELECT ${quantityColumns} FROM kitchen_supply_items WHERE id = ?`).get(item.id)
  };
}

module.exports = { installCatalog, listKitchenSupplies, changeKitchenSupply, changeKitchenSupplyBatch };
