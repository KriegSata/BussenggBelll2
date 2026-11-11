const { tracksStock } = require('./inventory');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const managers = ['OWNER', 'MANAGER'];
const integer = (value, label, min = 0) => {
  if (value === '' || value === null || typeof value === 'boolean') throw fail(`Enter a valid ${label}.`);
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > 1000000) throw fail(`${label} must be a whole number from ${min} to 1,000,000.`);
  return number;
};
const columns = 'id, name, kind, unit, unit_price AS "usualPrice", on_hand AS "onHand", reorder_point AS "reorderPoint", visible, removed, sort_order AS "sortOrder"';
async function listTakeout(db, { manage = false, kitchen = false } = {}) {
  return db.prepare(`SELECT ${columns} FROM takeout_items ${manage ? '' : `WHERE removed = 0 ${kitchen ? '' : 'AND visible = 1'}`} ORDER BY sort_order, id`).all();
}
async function changeTakeout(db, user, body, audit, now) {
  if (!managers.includes(user.role)) throw fail('Only Owner and Manager can manage takeout foods.', 403);
  const action = body.action;
  if (!['add', 'edit', 'show', 'hide', 'remove', 'restore', 'move'].includes(action)) throw fail('Choose a valid takeout action.');
  let item;
  if (action !== 'add') {
    item = await db.prepare(`SELECT ${columns} FROM takeout_items WHERE id = ? FOR UPDATE`).get(integer(body.id, 'Food ID', 1));
    if (!item) throw fail('Takeout food not found.', 404);
  }
  if (action === 'add' || action === 'edit') {
    const name = String(body.name || '').trim().replace(/\s+/g, ' ');
    const kind = String(body.kind || '').trim().replace(/\s+/g, ' ');
    const unit = String(body.unit || '').trim();
    const price = Number(body.usualPrice), onHand = integer(body.onHand, 'Available quantity'), reorderPoint = integer(body.reorderPoint, 'Low-stock point');
    if (!name || name.length > 100 || !kind || kind.length > 60 || !unit || unit.length > 20 || body.usualPrice === '' || !Number.isFinite(price) || price < 0 || price > 1000000) throw fail('Enter a food name, kind, unit and valid price.');
    if (item && Number(body.expectedOnHand) !== item.onHand) throw fail('Takeout availability changed. Refresh before editing.', 409);
    if (item && item.onHand > 0 && unit !== item.unit) throw fail('The unit cannot change while this food has available stock.');
    const delta = onHand - (item?.onHand || 0), reason = String(body.reason || '').trim();
    if (delta && (!reason || reason.length > 500)) throw fail('A reason is required when changing available quantity.');
    if (action === 'add') {
      const order = await db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM takeout_items').get();
      const created = await db.prepare('INSERT INTO takeout_items (name,kind,unit,unit_price,on_hand,reorder_point,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(name, kind, unit, price, onHand, reorderPoint, order.next, now(), now());
      item = { id: created.lastInsertRowid };
    } else {
      await db.prepare('UPDATE takeout_items SET name=?, kind=?, unit=?, unit_price=?, on_hand=?, reorder_point=?, updated_at=? WHERE id=?').run(name, kind, unit, price, onHand, reorderPoint, now(), item.id);
    }
    if (delta) await db.prepare("INSERT INTO takeout_movements (takeout_item_id,action,quantity,unit,actor_id,note,created_at) VALUES (?,'ADJUSTMENT',?,?,?,?,?)").run(item.id, delta, unit, user.id, reason, now());
    await audit(user, `TAKEOUT_${action.toUpperCase()}`, 'takeout_item', item.id, { name, kind, unit, price, onHand, reorderPoint, reason });
  } else if (['show', 'hide', 'remove', 'restore'].includes(action)) {
    if (action === 'remove' && item.onHand > 0) throw fail('Serve or adjust the remaining takeout stock before removing this food.', 409);
    const column = ['show', 'hide'].includes(action) ? 'visible' : 'removed';
    await db.prepare(`UPDATE takeout_items SET ${column}=?, updated_at=? WHERE id=?`).run(['show', 'remove'].includes(action) ? 1 : 0, now(), item.id);
    await audit(user, `TAKEOUT_${action.toUpperCase()}`, 'takeout_item', item.id, { name: item.name });
  } else {
    const target = await db.prepare(`SELECT ${columns} FROM takeout_items WHERE id=?`).get(integer(body.targetId, 'Target food', 1));
    if (item.removed || !target || target.removed || item.id === target.id || !['before', 'after'].includes(body.position)) throw fail('Choose a valid reorder target.');
    const ordered = (await listTakeout(db, { kitchen: true })).filter(row => row.id !== item.id);
    ordered.splice(ordered.findIndex(row => row.id === target.id) + (body.position === 'after' ? 1 : 0), 0, item);
    for (let i = 0; i < ordered.length; i++) await db.prepare('UPDATE takeout_items SET sort_order=? WHERE id=?').run(i + 1, ordered[i].id);
    await audit(user, 'TAKEOUT_REORDERED', 'takeout_item', item.id, { ids: ordered.map(row => row.id) });
  }
  return { item: await db.prepare(`SELECT ${columns} FROM takeout_items WHERE id=?`).get(item.id) };
}
async function recordTakeout(db, user, body, audit, now, createReceipt) {
  if (!['KITCHEN', ...managers].includes(user.role)) throw fail('Only Kitchen, Owner and Manager can record takeout.', 403);
  if (!['PREPARE', 'SERVE'].includes(body.action)) throw fail('Choose Prepare or Serve takeout.');
  const quantity = integer(body.quantity, 'Quantity', 1);
  const item = await db.prepare(`SELECT ${columns} FROM takeout_items WHERE id=? AND removed=0 FOR UPDATE`).get(integer(body.itemId, 'Food ID', 1));
  if (!item) throw fail('Choose an active takeout food.', 404);
  let rawStockItemId = null, rawKilos = 0;
  if (body.action === 'PREPARE') {
    rawStockItemId = integer(body.rawStockItemId, 'Raw ingredient', 1);
    rawKilos = Number(body.rawKilos);
    if (!Number.isFinite(rawKilos) || rawKilos <= 0 || rawKilos > 1000000) throw fail('Enter a positive raw ingredient quantity in kilograms.');
    const stock = await db.prepare("SELECT * FROM stock_items WHERE id=? AND item_type='RAW' AND NOT EXISTS (SELECT 1 FROM inventory_preferences p WHERE p.stock_item_id=stock_items.id AND p.removed=1) FOR UPDATE").get(rawStockItemId);
    if (!stock || !tracksStock(stock.name) || stock.unit !== 'kg') throw fail('Choose an active raw ingredient measured in kilograms.');
    if (stock.on_hand - stock.reserved < rawKilos) throw fail('There is not enough available raw stock. Refresh and try again.', 409);
    if (item.onHand + quantity > 1000000) throw fail('Available takeout stock cannot exceed 1,000,000.');
    await db.prepare('UPDATE stock_items SET on_hand=on_hand-? WHERE id=?').run(rawKilos, stock.id);
  } else if (quantity > item.onHand) throw fail('Served quantity exceeds available takeout stock.', 409);
  const cookedKilos = body.action === 'SERVE' ? Number(body.cookedKilos) : null;
  if (body.action === 'SERVE' && (typeof body.cookedKilos === 'boolean' || !Number.isFinite(cookedKilos) || cookedKilos <= 0 || cookedKilos > 1000000)) throw fail('Enter the cooked food weight served for takeout in kilograms.');
  const delta = body.action === 'PREPARE' ? quantity : -quantity;
  await db.prepare('UPDATE takeout_items SET on_hand=on_hand+?, updated_at=? WHERE id=?').run(delta, now(), item.id);
  const result = await db.prepare('INSERT INTO takeout_movements (takeout_item_id,action,quantity,unit,raw_stock_item_id,raw_kilos,cooked_kilos,actor_id,note,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(item.id, body.action, delta, item.unit, rawStockItemId, rawKilos, cookedKilos, user.id, String(body.note || '').trim().slice(0, 500), now());
  const reference = `TAKEOUT-${result.lastInsertRowid}`;
  if (rawStockItemId) await db.prepare("INSERT INTO inventory_ledger (stock_item_id,action,kilos,reference,actor_id,created_at) VALUES (?,'TAKEOUT_COOKING',?,?,?,?)").run(rawStockItemId, -rawKilos, reference, user.id, now());
  const receipt = await createReceipt(user, { sourceType: 'TAKEOUT', sourceReference: reference, action: body.action === 'PREPARE' ? 'TAKEOUT_PREPARED' : 'TAKEOUT_SERVED', kilos: cookedKilos || 0, deviceId: body.deviceId, items: [{ takeoutItemId: item.id, name: item.name, quantity, unit: item.unit, rawStockItemId, rawKilos, cookedKilos }], condition: `${quantity} ${item.unit} · ${item.name}` });
  await audit(user, `TAKEOUT_${body.action}`, 'takeout_movement', result.lastInsertRowid, { itemId: item.id, quantity, unit: item.unit, rawStockItemId, rawKilos, cookedKilos });
  return { receipt, item: { ...item, onHand: item.onHand + delta } };
}
module.exports = { listTakeout, changeTakeout, recordTakeout };
