const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {createTestDatabase}=require('./helpers/postgres');
let db,server,cleanup,base,chicken,clq,skin,pork,fried;
before(async()=>{
  cleanup=await createTestDatabase();({db}=require('../src/db'));await require('../src/db').ready;
  for(const name of ['Chicken','CLQ','Chicken skin','Ingredient test pork']) {
    const row=await db.prepare("INSERT INTO stock_items(name,category,item_type,on_hand,usual_price) VALUES (?,'raw food','RAW',100,100) ON CONFLICT(name) DO UPDATE SET on_hand=100 RETURNING id").get(name);
    if(name==='Chicken')chicken=row.id;else if(name==='CLQ')clq=row.id;else if(name==='Chicken skin')skin=row.id;else pork=row.id;
  }
  fried=(await db.prepare("SELECT id FROM stock_items WHERE name='Fried Chicken'").get()).id;
  await db.prepare("DELETE FROM settings WHERE key='dish_ingredient_links_v1'").run();await require('../src/dish-ingredients').seed(db);
  ({server}=require('../src/server'));await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base='http://127.0.0.1:'+server.address().port;
});
after(async()=>{if(server)await new Promise(r=>server.close(r));if(db)await db.close();if(cleanup)await cleanup();});
async function call(url,body,user='kitchen-1') {const r=await fetch(base+url,{method:body?'POST':'GET',headers:{'content-type':'application/json','x-user-id':user},...(body?{body:JSON.stringify(body)}:{})});return{status:r.status,body:await r.json()};}
test('Fried Chicken permits chicken choices without linking pork',async()=>{
  const response=await call('/api/bootstrap');const dish=response.body.dishes.find(d=>d.id===fried);
  assert.deepEqual([...dish.ingredientIds].sort((a,b)=>a-b),[chicken,clq,skin].sort((a,b)=>a-b));
  const before=(await db.prepare('SELECT on_hand FROM stock_items WHERE id=?').get(pork)).on_hand;
  const rejected=await call('/api/batches',{dishId:fried,stockItemId:pork,rawKilos:2,cookedKilos:2});
  assert.equal(rejected.status,400);assert.match(rejected.body.error,/not linked/);
  assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id=?').get(pork)).on_hand,before);
  const cooked=await call('/api/batches',{dishId:fried,stockItemId:clq,rawKilos:2,cookedKilos:2});assert.equal(cooked.status,201);
  assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id=?').get(clq)).on_hand,98);
});
test('a chef choice for an unlinked dish becomes its saved ingredient after successful cooking',async()=>{
  const dish=await db.prepare("INSERT INTO stock_items(name,category,item_type) VALUES ('Unlinked recipe test','raw food','DISH') RETURNING id").get();
  assert.equal((await call('/api/batches',{dishId:dish.id,stockItemId:pork,rawKilos:1,cookedKilos:1})).status,201);
  assert.equal((await db.prepare('SELECT ingredient_id FROM dish_ingredient_links WHERE dish_id=?').get(dish.id)).ingredient_id,pork);
  assert.equal((await call('/api/batches',{dishId:dish.id,stockItemId:clq,rawKilos:1,cookedKilos:1})).status,400);
});
test('an admin can change allowed ingredients while non-admins cannot',async()=>{
  const body={action:'edit',id:fried,name:'Fried Chicken',ingredientIds:[chicken,clq]};
  assert.equal((await call('/api/inventory/manage',body,'kitchen-1')).status,403);
  assert.equal((await call('/api/inventory/manage',body,'owner-1')).status,200);
  assert.equal((await call('/api/inventory/manage',{...body,ingredientIds:[fried]},'owner-1')).status,400);
  assert.deepEqual((await db.prepare('SELECT ingredient_id FROM dish_ingredient_links WHERE dish_id=? ORDER BY ingredient_id').all(fried)).map(r=>r.ingredient_id),[chicken,clq].sort((a,b)=>a-b));
});

test('existing snapshot dishes receive initial links when demo seeding is disabled',async()=>{
  const corn=await db.prepare("INSERT INTO stock_items(name,category,item_type,on_hand) VALUES ('Whole kernel corn','grocery (food & non-food)','RAW',10) ON CONFLICT(name) DO UPDATE SET on_hand=10 RETURNING id").get();
  const soup=(await db.prepare("SELECT id FROM stock_items WHERE name='Corn Soup'").get()).id;
  await db.prepare('DELETE FROM dish_ingredient_links WHERE dish_id=?').run(soup);
  await db.prepare("DELETE FROM settings WHERE key='dish_ingredient_links_v1'").run();
  const previous=process.env.TONG_SKIP_SEED;
  try {process.env.TONG_SKIP_SEED='1';await require('../src/database/migrate').initialize();}
  finally {if(previous===undefined)delete process.env.TONG_SKIP_SEED;else process.env.TONG_SKIP_SEED=previous;}
  assert.equal((await db.prepare('SELECT ingredient_id FROM dish_ingredient_links WHERE dish_id=?').get(soup)).ingredient_id,corn.id);
  assert.equal((await db.prepare('SELECT on_hand FROM stock_items WHERE id=?').get(corn.id)).on_hand,10);
});
