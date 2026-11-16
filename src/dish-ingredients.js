const defaultLinks = [
  ['Fried Chicken', ['Chicken','CLQ','Chicken skin']],
  ['Chicharon Chicken Skin', ['Chicken skin']],
  ['Corn Soup', ['Whole kernel corn']],
  ['Guso Kinilaw', ['Guso']],
  ['Sinigang Bangus Belly', ['Bangus belly']],
  ['Tahong Guisado', ['Tahong (mussels)', 'Tahong']]
];
async function seed(db) {
  if (await db.prepare("SELECT 1 FROM settings WHERE key='dish_ingredient_links_v1'").get()) return;
  for (const [dishName, names] of defaultLinks) {
    const dish=await db.prepare("SELECT id FROM stock_items WHERE lower(name)=lower(?) AND item_type='DISH'").get(dishName);
    if(!dish || await db.prepare('SELECT 1 FROM dish_ingredient_links WHERE dish_id=?').get(dish.id)) continue;
    const ingredients=[];
    for(const name of names) {
      const item=await db.prepare("SELECT id FROM stock_items WHERE lower(name)=lower(?) AND item_type='RAW' AND NOT EXISTS(SELECT 1 FROM inventory_preferences p WHERE p.stock_item_id=stock_items.id AND p.removed=1)").get(name);
      if(item) ingredients.push(item.id);
    }
    for(const id of ingredients) await db.prepare('INSERT INTO dish_ingredient_links(dish_id,ingredient_id) VALUES (?,?) ON CONFLICT DO NOTHING').run(dish.id,id);
  }
  await db.prepare("INSERT INTO settings(key,value) VALUES ('dish_ingredient_links_v1','installed') ON CONFLICT DO NOTHING").run();
}
module.exports={seed};
