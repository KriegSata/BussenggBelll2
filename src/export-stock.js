const { listInventory } = require('./inventory-management');
const { listTakeout } = require('./takeout');
const { tracksStock } = require('./inventory');
const { reportDate } = require('./reporting');

const bucket = category => ['raw food', 'seafood', 'produce', 'prepared'].includes(String(category).trim().toLowerCase()) ? 'raw' : 'grocery';
async function exportStock(db, user, range, selected) {
  if (!selected.length || selected.some(value => !['raw', 'grocery', 'takeout'].includes(value))) throw Object.assign(new Error('Select valid stock categories.'), { status: 400 });
  if (user.role === 'ONLINE_MARKETING' && selected.some(value => value !== 'takeout')) throw Object.assign(new Error('Online Marketing can export takeout availability only.'), { status: 403 });
  const sections = [];
  if (selected.some(value => value !== 'takeout')) {
    const inventory = await listInventory(db);
    const movements = await db.prepare(`SELECT s.name, s.category, s.unit, m.action, m.quantity, m.reference, m.created_at
      FROM (
        SELECT stock_item_id, action, kilos AS quantity, reference, created_at FROM inventory_ledger l WHERE ${reportDate('l.created_at', range)}
        UNION ALL
        SELECT stock_item_id, 'COOKING', -raw_kilos, reference, created_at FROM batches b WHERE ${reportDate('b.created_at', range)}
        UNION ALL
        SELECT b.stock_item_id, 'COOKING_REVERSED', b.raw_kilos, b.reference, r.created_at FROM batches b
          JOIN custody_receipts c ON c.source_type='BATCH' AND c.source_reference=b.reference
          JOIN reversals r ON r.receipt_id=c.id WHERE ${reportDate('r.created_at', range)}
      ) m JOIN stock_items s ON s.id=m.stock_item_id WHERE s.item_type='RAW' ORDER BY m.created_at, m.reference`).all();
    for (const key of ['raw', 'grocery'].filter(value => selected.includes(value))) {
      const title = key === 'raw' ? 'Raw food' : 'Grocery';
      const items = inventory.filter(item => bucket(item.category) === key);
      const low = item => item.onHand - item.reserved <= item.reorderPoint;
      items.sort((a, b) => Number(low(b)) - Number(low(a)));
      sections.push({ title: `${title} — current balances`, headers: ['Item', 'Unit', 'On hand', 'Reserved', 'Available', 'Unit price (PHP)', 'Stock value (PHP)', 'Status'], rows: items.map(item => [item.name, item.unit, item.onHand, item.reserved, item.onHand - item.reserved, item.usualPrice, Math.round(item.onHand * item.usualPrice * 100) / 100, low(item) ? 'Reorder soon' : 'Available']) });
      sections.push({ title: `${title} — stock movements`, headers: ['Date / time (Manila)', 'Item', 'Unit', 'Action', 'Quantity change', 'Reference'], rows: movements.filter(item => tracksStock(item.name) && bucket(item.category) === key).map(item => [item.created_at, item.name, item.unit, item.action, item.quantity, item.reference]) });
    }
  }
  if (selected.includes('takeout')) {
    const restricted = user.role === 'ONLINE_MARKETING';
    const items = await listTakeout(db, { kitchen: !restricted });
    sections.push({ title: 'Available for takeout — current balances', headers: ['Food', 'Kind', 'Unit', 'Available', 'Unit price (PHP)', 'Stock value (PHP)', 'Status'], rows: items.map(item => [item.name, item.kind, item.unit, item.onHand, item.usualPrice, Math.round(item.onHand * item.usualPrice * 100) / 100, item.onHand <= item.reorderPoint ? 'Reorder soon' : 'Available']) });
    const movements = await db.prepare(`SELECT t.*, i.name FROM takeout_movements t JOIN takeout_items i ON i.id=t.takeout_item_id
      WHERE ${reportDate('t.created_at', range)} ${restricted ? 'AND i.visible=1 AND i.removed=0' : ''} ORDER BY t.created_at, t.id`).all();
    sections.push({ title: 'Takeout — stock movements', headers: ['Date / time (Manila)', 'Food', 'Unit', 'Action', 'Quantity change', 'Cooked kilos', 'Note'], rows: movements.map(item => [item.created_at, item.name, item.unit, item.action, item.quantity, item.cooked_kilos, item.note]) });
  }
  return { sections };
}
module.exports = { exportStock };
