const { buckets, tracksStock, isFoodIngredient, trackedSql, RAW_FOOD } = require('./inventory');

async function listInventory(db, includeRemoved = false, includeDishes = false) {
  return db.prepare(`SELECT s.id, s.name, s.category, s.unit, s.item_type AS "itemType", s.on_hand AS "onHand", s.reserved, s.freezer,
    s.reorder_point AS "reorderPoint", s.usual_price AS "usualPrice", s.current_price AS "currentPrice", ARRAY(SELECT ingredient_id FROM dish_ingredient_links WHERE dish_id=s.id ORDER BY ingredient_id) AS "ingredientIds",
    COALESCE((SELECT price FROM (
      SELECT ri.unit_price AS price, r.created_at, ri.id FROM request_items ri JOIN requests r ON r.id = ri.request_id
        WHERE ri.stock_item_id = s.id AND ri.unit_price IS NOT NULL AND r.status <> 'CANCELLED'
      UNION ALL
      SELECT pi.estimated_price AS price, pr.created_at, pi.id FROM purchase_items pi JOIN purchase_requests pr ON pr.id = pi.purchase_request_id
        WHERE pi.stock_item_id = s.id AND pr.status <> 'HELD'
      ) prices ORDER BY created_at DESC, id DESC LIMIT 1), s.usual_price) AS "recentPrice",
    COALESCE(p.visible, 1) AS visible, COALESCE(p.removed, 0) AS removed, COALESCE(p.sort_order, s.id) AS "sortOrder"
    FROM stock_items s LEFT JOIN inventory_preferences p ON p.stock_item_id = s.id
    WHERE ${trackedSql('s.')} ${includeRemoved ? '' : 'AND COALESCE(p.removed, 0) = 0'}
    ${includeDishes ? '' : "AND s.item_type = 'RAW'"}
    ORDER BY COALESCE(p.sort_order, s.id), s.id`).all();
}

async function changeInventory(db, body, user, audit, now) {
  const action = body.action;
  const items = await listInventory(db, true, true);
  let item = items.find(item => item.id === Number(body.id));
  if (action !== 'add' && !item) throw new Error('A valid inventory item is required.');
  if (action === 'add' || action === 'edit') {
    const itemType = item?.itemType || body.itemType || 'RAW';
    if (!['RAW', 'DISH'].includes(itemType)) throw new Error('A valid item type is required.');
    const category = itemType === 'DISH' ? RAW_FOOD : body.category;
    const name = String(body.name || '').trim().replace(/\s+/g, ' ');
    const unit = String(body.unit || item?.unit || 'kg').trim();
    const onHand = itemType === 'DISH' ? (item?.onHand || 0) : Number(body.onHand), reorderPoint = itemType === 'DISH' ? 0 : Number(body.reorderPoint), usualPrice = itemType === 'DISH' ? 0 : Number(body.usualPrice);
    if (!name || name.length > 100 || !tracksStock(name) || !buckets.includes(category) || !unit || unit.length > 20 ||
        ![onHand, reorderPoint, usualPrice].every(value => Number.isFinite(value) && value >= 0)) throw new Error('A valid name, bucket, unit and nonnegative quantities are required. Ice and water are not stock tracked.');
    // Price is entered like the delivery screen: whole units or up to 2 decimals, never negative.
    if (itemType !== 'DISH' && (!/^\d+(\.\d{1,2})?$/.test(String(body.usualPrice)) || !Number.isSafeInteger(Math.round(usualPrice * 100)) || usualPrice >= 1e14)) throw new Error('Enter a price with up to 2 decimal places, for example 350 or 350.50.');
    // A manual price change has to say why, and keeps current_price and its history in step.
    const priceChanged = itemType !== 'DISH' && (action === 'add' || usualPrice !== (item.currentPrice ?? item.usualPrice));
    const priceNote = String(body.priceNote || '').trim();
    if (priceChanged && action === 'edit' && !priceNote) throw new Error('A note is required to explain the price change.');
    if (priceNote.length > 500) throw new Error('The price note must be 500 characters or fewer.');
    if (item && onHand < item.reserved) throw new Error('Stock cannot be lower than the reserved quantity.');
    if (item && body.expectedOnHand !== undefined && Number(body.expectedOnHand) !== item.onHand) throw new Error('Stock changed since you opened this item. Refresh inventory before editing.');
    const duplicate = await db.prepare('SELECT id FROM stock_items WHERE lower(name) = lower(?) AND id <> ?').get(name, item?.id || 0);
    if (duplicate) throw new Error('A unique item name is required. Restore an existing removed item instead.');
    const ingredientIds = itemType === 'DISH' && body.ingredientIds !== undefined ? body.ingredientIds : item?.ingredientIds || [];
    if (!Array.isArray(ingredientIds) || ingredientIds.some(id => !Number.isSafeInteger(id) || !items.some(raw => raw.id === id && raw.itemType === 'RAW' && !raw.removed && isFoodIngredient(raw.name)))) throw new Error('Choose valid active food ingredients. Non-food supplies cannot be linked to a dish.');
    const delta = onHand - (item?.onHand || 0);
    const reason = String(body.reason || '').trim();
    if (delta !== 0 && !reason) throw new Error('A reason is required for a stock quantity adjustment.');
    if (action === 'add') {
      const created = await db.prepare('INSERT INTO stock_items (name,category,unit,on_hand,reorder_point,usual_price,item_type) VALUES (?,?,?,?,?,?,?)').run(name, category, unit, onHand, reorderPoint, usualPrice, itemType);
      item = { id: created.id };
      const order = Math.max(0, ...items.map(item => item.sortOrder)) + 1;
      await db.prepare('INSERT INTO inventory_preferences (stock_item_id,sort_order) VALUES (?,?)').run(item.id, order);
    } else {
      await db.prepare('UPDATE stock_items SET name = ?, category = ?, unit = ?, on_hand = ?, reorder_point = ?, usual_price = ? WHERE id = ?').run(name, category, unit, onHand, reorderPoint, usualPrice, item.id);
    }
    if(itemType === 'DISH') {
      await db.prepare('DELETE FROM dish_ingredient_links WHERE dish_id=?').run(item.id);
      for(const id of new Set(ingredientIds)) await db.prepare('INSERT INTO dish_ingredient_links(dish_id,ingredient_id) VALUES (?,?)').run(item.id,id);
    }
    if (delta !== 0) {
      await db.prepare("INSERT INTO inventory_ledger (stock_item_id,action,kilos,reference,actor_id,created_at) VALUES (?, 'MANUAL_ADJUSTMENT', ?, ?, ?, ?)").run(item.id, delta, `INVENTORY-${item.id}`, user.id, now());
      await audit(user, 'INVENTORY_ADJUSTED', 'stock_item', item.id, { delta, onHand, reason });
    }
    if (priceChanged) {
      await db.prepare('UPDATE stock_items SET current_price = ?, price_updated_at = ? WHERE id = ?').run(usualPrice, now(), item.id);
      await db.prepare(`INSERT INTO item_price_history
        (stock_item_id, price, effective_date, source, delivery_id, changed_by, note, created_at)
        VALUES (?, ?, (statement_timestamp() AT TIME ZONE 'Asia/Manila')::date, 'MANUAL', NULL, ?, ?, ?)`)
        .run(item.id, usualPrice, user.id, priceNote || 'Initial inventory price', now());
    }
    await audit(user, `INVENTORY_${action.toUpperCase()}`, 'stock_item', item.id, { before: action === 'edit' ? items.find(row => row.id === item.id) : null, name, category, itemType, unit, onHand, reorderPoint, usualPrice, reason });
  } else if (['show', 'hide', 'remove', 'restore'].includes(action)) {
    const column = ['show', 'hide'].includes(action) ? 'visible' : 'removed';
    const value = ['show', 'remove'].includes(action) ? 1 : 0;
    await db.prepare(`INSERT INTO inventory_preferences (stock_item_id, ${column}, sort_order) VALUES (?,?,?) ON CONFLICT (stock_item_id) DO UPDATE SET ${column} = EXCLUDED.${column}`).run(item.id, value, item.sortOrder);
    await audit(user, `INVENTORY_${action.toUpperCase()}`, 'stock_item', item.id, { name: item.name });
  } else if (['up', 'down', 'move'].includes(action)) {
    const ordered = items.filter(row => !row.removed && row.category === item.category && row.itemType === item.itemType);
    const index = ordered.findIndex(row => row.id === item.id);
    if (action === 'move') {
      const target = ordered.find(row => row.id === Number(body.targetId));
      if (index < 0 || !target || target.id === item.id || !['before', 'after'].includes(body.position)) throw new Error('A valid move within the bucket is required.');
      ordered.splice(index, 1);
      ordered.splice(ordered.indexOf(target) + (body.position === 'after' ? 1 : 0), 0, item);
    } else {
      const destination = index + (action === 'up' ? -1 : 1);
      if (index < 0 || destination < 0 || destination >= ordered.length) throw new Error('A valid move within the bucket is required.');
      [ordered[index], ordered[destination]] = [ordered[destination], ordered[index]];
    }
    for (let i = 0; i < ordered.length; i++) await db.prepare('INSERT INTO inventory_preferences (stock_item_id,sort_order) VALUES (?,?) ON CONFLICT (stock_item_id) DO UPDATE SET sort_order = EXCLUDED.sort_order').run(ordered[i].id, i + 1);
    await audit(user, 'INVENTORY_REORDERED', 'stock_item', item.id, { direction: action, ids: ordered.map(row => row.id) });
  } else throw new Error('A valid inventory action is required.');
  return (await listInventory(db, true, true)).find(row => row.id === item.id);
}
module.exports = { listInventory, changeInventory };
