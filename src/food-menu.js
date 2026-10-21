const foodMenu = [
  'Champorado', 'Chicharon Chicken Skin', 'Corn Soup', 'Fried Chicken', 'Fried Kangkong',
  'Ginataang Kalabasa with Pork', 'Ginataang Nangka', 'Grilled Tuna Panga', 'Gulaman with Papaya',
  'Guso Kinilaw', 'Kamote Tops Kinilaw', 'Native Biko', 'Maja Blanca', 'Monggo Soup',
  'Mongo Soup (1 Kilo)', 'Pancit Guisado', 'Pork Dinuguan', 'Pork Humba', 'Sinigang Bangus Belly', 'Tahong Guisado'
];

async function installFoodMenu(db) {
  await db.withSession(true, async () => {
    await db.exec('BEGIN');
    try {
      if (!await db.prepare("SELECT 1 FROM settings WHERE key = 'prepared_menu_v1'").get()) {
        for (const [index, name] of foodMenu.entries()) {
          const item = await db.prepare("INSERT INTO stock_items (name, category, item_type) VALUES (?, 'raw food', 'DISH') ON CONFLICT (name) DO UPDATE SET item_type = 'DISH' RETURNING id").get(name);
          await db.prepare('INSERT INTO inventory_preferences (stock_item_id, visible, removed, sort_order) VALUES (?, 1, 0, ?) ON CONFLICT (stock_item_id) DO UPDATE SET visible = 1, removed = 0, sort_order = EXCLUDED.sort_order').run(item.id, index + 1);
        }
        await db.prepare("UPDATE stock_items SET item_type = 'DISH' WHERE id = 4 AND name IN ('Humba Prepared', 'Humba men')").run();
        await db.prepare("INSERT INTO inventory_preferences (stock_item_id, visible, removed, sort_order) SELECT id, 0, 1, id FROM stock_items WHERE id = 4 AND name IN ('Humba Prepared', 'Humba men') ON CONFLICT (stock_item_id) DO UPDATE SET removed = 1").run();
        await db.prepare("INSERT INTO settings (key, value) VALUES ('prepared_menu_v1', 'installed')").run();
      }
      await db.exec('COMMIT');
    } catch (error) { await db.exec('ROLLBACK'); throw error; }
  });
}

module.exports = { foodMenu, installFoodMenu };
