const fs = require('node:fs');
const path = require('node:path');
const { db } = require('../db');
const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

async function initialize() {
  await db.exec(schema);
  await db.exec(`ALTER TABLE approvals ADD COLUMN IF NOT EXISTS purchase_item_id INTEGER REFERENCES purchase_items(id);
    ALTER TABLE approvals ADD COLUMN IF NOT EXISTS reviewed_by TEXT REFERENCES users(id);
    ALTER TABLE approvals ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
    ALTER TABLE purchase_items ADD COLUMN IF NOT EXISTS draft_reason TEXT;`);
  await db.exec('ALTER TABLE takeout_movements ADD COLUMN IF NOT EXISTS cooked_kilos DOUBLE PRECISION CHECK (cooked_kilos > 0 AND cooked_kilos <= 1000000)');
  await db.exec('ALTER TABLE kitchen_supply_movements ADD COLUMN IF NOT EXISTS batch_reference TEXT');
  await db.exec('ALTER TABLE approvals ADD COLUMN IF NOT EXISTS quantity DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (quantity >= 0)');
  await db.exec(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS paid_amount DOUBLE PRECISION;
    UPDATE payments SET paid_amount = CASE WHEN status='RELEASED' THEN amount ELSE 0 END WHERE paid_amount IS NULL OR paid_amount = 0;
    ALTER TABLE payments ALTER COLUMN paid_amount SET DEFAULT 0;
    ALTER TABLE payments ALTER COLUMN paid_amount SET NOT NULL;
    DO $$ DECLARE constraint_name text; BEGIN
      FOR constraint_name IN SELECT conname FROM pg_constraint WHERE conrelid = 'purchase_requests'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%status%'
      LOOP EXECUTE format('ALTER TABLE purchase_requests DROP CONSTRAINT %I', constraint_name); END LOOP;
      ALTER TABLE purchase_requests ADD CONSTRAINT purchase_requests_status_check CHECK (status IN ('PENDING_APPROVAL','HELD','DECLINED','APPROVED','PENDING_PAYMENT','PARTIAL','PAID')) NOT VALID;
    END $$;`);
  await db.exec(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
    ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('OWNER','MANAGER','ACCOUNTANT','KITCHEN','WAITER','ONLINE_MARKETING'));
    ALTER TABLE people_accounts DROP CONSTRAINT IF EXISTS people_accounts_role_check;
    ALTER TABLE people_accounts ADD CONSTRAINT people_accounts_role_check CHECK (role IN ('OWNER','MANAGER','ACCOUNTANT','KITCHEN','WAITER','ONLINE_MARKETING'));`);
  await db.exec("ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS item_type TEXT NOT NULL DEFAULT 'RAW' CHECK (item_type IN ('RAW','DISH')); ALTER TABLE batches ADD COLUMN IF NOT EXISTS dish_id INTEGER REFERENCES stock_items(id);");
  await db.exec('CREATE TABLE IF NOT EXISTS dish_ingredient_links (dish_id INTEGER NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE, ingredient_id INTEGER NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE, PRIMARY KEY(dish_id,ingredient_id), CHECK(dish_id<>ingredient_id))');
  await db.exec(`ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS bank_name TEXT;
    ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS category TEXT;
    ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS account_name TEXT;
    ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS account_number TEXT;
    ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS payment_instructions TEXT;
    ALTER TABLE purchase_requests ADD COLUMN IF NOT EXISTS due_date DATE;
    ALTER TABLE purchase_requests ADD COLUMN IF NOT EXISTS invoice_description TEXT NOT NULL DEFAULT '';`);
  await db.exec('ALTER TABLE service_logs ADD COLUMN IF NOT EXISTS batch_id INTEGER REFERENCES batches(id)');
  await db.exec(`ALTER TABLE request_items ADD COLUMN IF NOT EXISTS unit_price NUMERIC(16,2) CHECK (unit_price >= 0);
    ALTER TABLE request_items ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
    ALTER TABLE request_items ADD COLUMN IF NOT EXISTS unit TEXT;`);
  await require('../eod-history').installHistory(db);
  const priceHistory = require('../price-history');
  await priceHistory.install(db);
  await require('../replenishment').install(db);
  await require('../item-costs').install(db);
  await require('../kitchen-supplies').installCatalog(db);
  await require('../table-bookings').install(db);
  if (process.env.TONG_SKIP_SEED === "1") {
    if (await db.prepare('SELECT 1 FROM users LIMIT 1').get()) await require('../table-bookings').seed(db);
    if (await db.prepare("SELECT 1 FROM stock_items WHERE item_type='DISH' LIMIT 1").get()) await require('../dish-ingredients').seed(db);
    if (process.env.TONG_DEMO === '1') await installPaymentDemo();
    return;
  }
  await db.exec(`UPDATE stock_items SET category = CASE WHEN category IN ('Seafood', 'Produce', 'Prepared', 'raw food') THEN 'raw food' ELSE 'grocery (food & non-food)' END WHERE category NOT IN ('raw food', 'grocery (food & non-food)')`);
  const users = [["owner-1","Tong Owner","OWNER","Owner PC"],["manager-1","Operations Manager","MANAGER","Manager PC"],["accountant-1","Receiving Accountant","ACCOUNTANT","Accountant PC"],["kitchen-1","Kitchen Lead","KITCHEN","Kitchen PC"],["waiter-1","Service Waiter","WAITER","Waiter PC"],["marketing-1","Online Marketing","ONLINE_MARKETING","Online Marketing"]];
  for (const user of users) await db.prepare("INSERT INTO users (id,name,role,station) VALUES (?,?,?,?) ON CONFLICT (id) DO NOTHING").run(...user);
  await require('../table-bookings').seed(db);
  for (const setting of [["purchase_limit","5000"],["discount_limit","10"],["cutoff_time","20:00"],["approval_wait_minutes","30"],["escalation_minutes","30"]]) await db.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT (key) DO NOTHING").run(...setting);
  for (const supplier of [[1,"Pasil Seafood Market","MARKET"],[2,"Carbon Vegetable Market","MARKET"],[3,"Main Grocery Supplier","SUPPLIER"],[4,"Back-up Supplier","SUPPLIER"]]) await db.prepare("INSERT INTO suppliers (id,name,source_type) VALUES (?,?,?) ON CONFLICT (id) DO NOTHING").run(...supplier);
  await db.prepare("UPDATE suppliers SET name = 'Back-up Supplier' WHERE id = 4 AND name = 'Backup Supplier'").run();
  for (const item of [[1,"Shrimp","raw food",30,0,0,10,350],[2,"Fish","raw food",22,0,0,8,280],[3,"Vegetables","raw food",25,0,0,8,120],[5,"Rice","grocery (food & non-food)",40,0,0,10,25]]) await db.prepare("INSERT INTO stock_items (id,name,category,on_hand,reserved,freezer,reorder_point,usual_price) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING").run(...item);
  await priceHistory.seed(db);
  await db.exec("SELECT setval(pg_get_serial_sequence('suppliers','id'), COALESCE((SELECT MAX(id) FROM suppliers), 1), true); SELECT setval(pg_get_serial_sequence('stock_items','id'), COALESCE((SELECT MAX(id) FROM stock_items), 1), true);");
  await require('../kitchen-supplies').installCatalog(db);
  if (process.env.TONG_DEMO === '1' || (process.env.npm_lifecycle_event === 'dev' && process.env.TONG_DEMO !== '0')) await installPaymentDemo();
  await require('../food-menu').installFoodMenu(db);
  await require('../dish-ingredients').seed(db);
}

async function installPaymentDemo() {
  for (const item of [["Chicken","raw food",260],["Beef","raw food",520],["Eggs","raw food",180],["Tuna","raw food",420],["Crab","raw food",680],["Squid","raw food",330]]) await db.prepare("INSERT INTO stock_items (name,category,usual_price) VALUES (?,?,?) ON CONFLICT (name) DO NOTHING").run(...item);
  await db.exec("UPDATE stock_items SET unit='crate' WHERE name IN ('Chicken','Eggs')");
  const suppliers = [
    [1, 'Pasil Seafood Market', 'Seafood (Isda)', 'BDO Unibank', 'Pasil Seafood Market', '0012-3456-7890', 'Transfer with invoice reference.'],
    [2, 'Carbon Vegetable Market', 'Vegetables', 'BPI', 'Carbon Vegetable Market', '4432-1100-9988', 'Transfer with invoice reference.'],
    [3, 'Main Grocery Supplier', 'Grocery', 'Metrobank', 'Main Grocery Supplier', '6789-0123-4567', 'Transfer with invoice reference.'],
    [4, 'Back-up Supplier', 'Poultry (Chicken)', 'GCash', 'Back-up Supplier', '0917-888-9900', 'Send payment with invoice reference.']
  ];
  for (const [id, name, category, bank, account, number, instructions] of suppliers) await db.prepare('UPDATE suppliers SET name=?, category=?, bank_name=?, account_name=?, account_number=?, payment_instructions=? WHERE id=?').run(name,category,bank,account,number,instructions,id);
  const invoices = [
    ['INV-1001',1,14500,'Tuna',25,580,'Fresh tuna and milkfish weekly supply',0,0], ['INV-1002',1,8200,'Crab',10,820,'Crabs and shrimp wholesale batch',1,1],
    ['INV-1003',4,22000,'Chicken',25,880,'Dressed chicken crate order',0,-1], ['INV-1004',2,3500,'Vegetables',25,140,'Assorted vegetables and spices bulk',2,3],
    ['INV-1005',4,11400,'Eggs',20,570,'Egg crates and duck order',0,4], ['INV-1006',1,9800,'Squid',20,490,'Squid and shellfish weekly supply',1,5],
    ['INV-1007',3,31000,'Beef',50,620,'Prime beef brisket and pork belly',2,2]
  ];
  for (const [ref, supplierId, total, stockName, quantity, price, description, daysAgo, daysDue] of invoices) {
    const created = new Date(Date.now() - daysAgo * 86400000).toISOString();
    const due = new Date(Date.now() + daysDue * 86400000).toISOString().slice(0,10);
    const purchase = await db.prepare(`INSERT INTO purchase_requests (reference,supplier_id,status,total_estimate,prepared_by,approved_by,created_at,approved_at,due_date,invoice_description)
      VALUES (?,?,'APPROVED',?,'accountant-1','manager-1',?,?,?,?) ON CONFLICT (reference) DO UPDATE SET due_date=EXCLUDED.due_date, invoice_description=EXCLUDED.invoice_description RETURNING id`).run(ref,supplierId,total,created,created,due,description);
    const item = await db.prepare('SELECT id FROM stock_items WHERE name=?').get(stockName);
    if (item) await db.prepare('INSERT INTO purchase_items (purchase_request_id,stock_item_id,kilos,estimated_price) SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM purchase_items WHERE purchase_request_id=?)').run(purchase.lastInsertRowid,item.id,quantity,price,purchase.lastInsertRowid);
  }
  for (const [ref, supplierId, amount, method, date] of [['INV-0998',1,18500,'GCASH',-2],['INV-0997',4,45000,'BANK',-6]]) {
    const created = new Date(Date.now() + date * 86400000).toISOString();
    const purchase = await db.prepare(`INSERT INTO purchase_requests (reference,supplier_id,status,total_estimate,prepared_by,approved_by,created_at,approved_at,due_date,invoice_description)
      VALUES (?,?,'APPROVED',?,'accountant-1','manager-1',?,?,?,?) ON CONFLICT (reference) DO UPDATE SET reference=EXCLUDED.reference RETURNING id`).run(ref,supplierId,amount,created,created,created.slice(0,10),'Demo completed invoice');
    await db.prepare("INSERT INTO payments (reference,purchase_request_id,amount,method,status,prepared_by,approved_by,released_by,created_at,approved_at,released_at) VALUES (?, ?, ?, ?, 'RELEASED','accountant-1','manager-1','accountant-1',?,?,?) ON CONFLICT (reference) DO NOTHING").run(`DEMO-${ref}`,purchase.lastInsertRowid,amount,method,created,created,created);
  }
}


const ready = initialize().catch(error => { error.message = 'PostgreSQL initialization failed: ' + error.message; throw error; });
module.exports = { ready, initialize };
