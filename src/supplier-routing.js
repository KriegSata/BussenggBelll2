const {tracksStock,isFoodIngredient}=require('./inventory');
const isNonFoodSupply=name=>tracksStock(name)&&!isFoodIngredient(name);
async function puregold(db) {
  const existing=await db.prepare("SELECT id,name FROM suppliers WHERE lower(btrim(name))='puregold' ORDER BY id LIMIT 1").get();
  if(existing){await db.prepare('UPDATE suppliers SET active=1 WHERE id=?').run(existing.id);return existing;}
  return db.prepare("INSERT INTO suppliers(name,source_type,active,category) VALUES ('Puregold','SUPPLIER',1,'Non-food supplies') RETURNING id,name").get();
}
async function supplierForItems(db,items,preferredId=null) {
  const names=[];
  for(const item of items) {
    const stock=item.name?item:await db.prepare('SELECT name FROM stock_items WHERE id=?').get(item.stockItemId??item.stock_item_id);
    if(!stock)throw Object.assign(new Error('Choose a valid stock item.'),{status:400});
    names.push(stock.name);
  }
  const supplies=names.filter(isNonFoodSupply);
  if(supplies.length && supplies.length!==names.length)throw Object.assign(new Error('Submit food and non-food items in separate requests. Non-food supplies are automatically ordered from Puregold.'),{status:400});
  if(supplies.length)return (await puregold(db)).id;
  return preferredId;
}
module.exports={isNonFoodSupply,puregold,supplierForItems};
