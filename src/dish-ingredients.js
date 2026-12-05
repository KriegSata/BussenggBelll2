const { isFoodIngredient } = require('./inventory');

const defaultLinks = [
  ['Champorado', ['Glutinous rice', 'Pilit', 'Evaporated milk', 'Condensed milk', 'Brown sugar', 'White sugar']],
  ['Chicharon Chicken Skin', ['Chicken skin', 'Crispy fry', 'Cooking oil']],
  ['Corn Soup', ['Whole kernel corn', 'Cream style corn']],
  ['Fried Chicken', ['Chicken', 'CLQ', 'Chicken skin']],
  ['Fried Kangkong', ['Kangkong', 'Crispy fry', 'All-purpose flour', 'Cornstarch', 'Cooking oil', 'Garlic mayo dip']],
  ['Ginataang Kalabasa with Pork', ['Kalabasa', 'Pork', 'Pork belly', 'Coconut milk', 'Coconut cream', 'Coco mama']],
  ['Ginataang Nangka', ['Young nangka', 'Pork', 'Shrimp', 'Coconut milk', 'Coconut cream', 'Coco mama']],
  ['Grilled Tuna Panga', ['Tuna panga', 'Tuna', 'Fish', 'Calamansi', 'Soy sauce']],
  ['Gulaman with Papaya', ['Gulaman (Green)', 'Gulaman (White)', 'Papaya', 'Condensed milk', 'Evaporated milk', 'All-purpose cream (Nestle cream)']],
  ['Guso Kinilaw', ['Guso', 'Coconut vinegar', 'Vinegar', 'Calamansi', 'Ginger', 'Red onion', 'Onion']],
  ['Kamote Tops Kinilaw', ['Kamote tops', 'Coconut vinegar', 'Vinegar', 'Calamansi', 'Ginger', 'Red onion', 'Onion', 'Tomato']],
  ['Native Biko', ['Glutinous rice', 'Pilit', 'Coconut milk', 'Coconut cream', 'Coco mama', 'Brown sugar', 'Kinugay']],
  ['Maja Blanca', ['Coconut milk', 'Coconut cream', 'Coco mama', 'Cornstarch', 'Whole kernel corn', 'Cream style corn', 'Condensed milk', 'Evaporated milk', 'White sugar', 'Cheese']],
  ['Monggo Soup', ['Mongo beans', 'Pork', 'Shrimp', 'Malunggay leaves', 'Chicharon']],
  ['Mongo Soup (1 Kilo)', ['Mongo beans', 'Pork', 'Shrimp', 'Malunggay leaves', 'Chicharon']],
  ['Pancit Guisado', ['Pancit canton', 'Tanghon', 'Vegetables', 'Cabbage', 'Carrots', 'Baguio beans', 'Pork', 'Chicken', 'Chicken breast', 'Shrimp', 'Soy sauce', 'Oyster sauce']],
  ['Pork Dinuguan', ['Pork', 'Pork belly', 'Pork blood', 'Pork liver', 'Green chili', 'Vinegar', 'Coconut vinegar', 'Garlic', 'Onion']],
  ['Pork Humba', ['Pork', 'Pork belly', 'Banana blossoms (dried)', 'Tausi', 'Soy sauce', 'Vinegar', 'Brown sugar', 'Pineapple juice / softdrink', 'Bay leaves', 'Black pepper', 'Garlic']],
  ['Sinigang Bangus Belly', ['Bangus belly', 'Fish', 'Sinigang mix', 'Radish', 'Kangkong', 'Eggplant', 'Green chili', 'Tomato', 'Onion']],
  ['Tahong Guisado', ['Tahong (mussels)', 'Tahong', 'Ginger', 'Garlic', 'Onion', 'Spring onion', 'Oyster sauce']]
];

async function seed(db) {
  const v1 = await db.prepare("SELECT 1 FROM settings WHERE key='dish_ingredient_links_v1'").get();
  const v2 = await db.prepare("SELECT 1 FROM settings WHERE key='dish_ingredient_links_v2'").get();
  if (v1 && v2) return;
  const rawItems = await db.prepare("SELECT id, name FROM stock_items WHERE item_type='RAW'").all();
  for (const raw of rawItems) {
    if (!isFoodIngredient(raw.name)) await db.prepare('DELETE FROM dish_ingredient_links WHERE ingredient_id=?').run(raw.id);
  }
  for (const [dishName, names] of defaultLinks) {
    const dish = await db.prepare("SELECT id FROM stock_items WHERE lower(name)=lower(?) AND item_type='DISH'").get(dishName);
    if (!dish || await db.prepare('SELECT 1 FROM dish_ingredient_links WHERE dish_id=?').get(dish.id)) continue;
    const ingredients = [];
    for (const name of names) {
      if (!isFoodIngredient(name)) continue;
      const item = await db.prepare("SELECT id FROM stock_items WHERE lower(name)=lower(?) AND item_type='RAW' AND NOT EXISTS(SELECT 1 FROM inventory_preferences p WHERE p.stock_item_id=stock_items.id AND p.removed=1)").get(name);
      if (item) ingredients.push(item.id);
    }
    for (const id of ingredients) await db.prepare('INSERT INTO dish_ingredient_links(dish_id,ingredient_id) VALUES (?,?) ON CONFLICT DO NOTHING').run(dish.id, id);
  }
  await db.prepare("INSERT INTO settings(key,value) VALUES ('dish_ingredient_links_v1','installed') ON CONFLICT DO NOTHING").run();
  await db.prepare("INSERT INTO settings(key,value) VALUES ('dish_ingredient_links_v2','installed') ON CONFLICT DO NOTHING").run();
}

module.exports = { defaultLinks, seed };
