require('dotenv').config();
const { Pool, types } = require("pg");
const { AsyncLocalStorage } = require("node:async_hooks");
// Keep the API's existing numeric and ISO date representation.
types.setTypeParser(20, Number);
types.setTypeParser(1700, Number);
types.setTypeParser(1082, (value) => value);
types.setTypeParser(1184, (value) => new Date(value).toISOString());
const { applyPendingRestore } = require("../scripts/backup");

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required. Set it to a PostgreSQL connection string before starting Tong.");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.PGPOOL_MAX || 10),
  ssl: process.env.PGSSL === "disable" ? false : (process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : undefined)
});
const sessions = new AsyncLocalStorage();

function placeholders(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

async function query(text, params = []) {
  return (sessions.getStore() || pool).query(placeholders(text), params);
}

const db = {
  query,
  async withSession(write, callback) {
    const client = await pool.connect();
    try {
      // Preserve SQLite's serialized writes across stations and server processes.
      if (write) await client.query("SELECT pg_advisory_lock(85421001)");
      return await sessions.run(client, callback);
    } finally {
      let cleanupError;
      try {
        await client.query("ROLLBACK");
        if (write) await client.query("SELECT pg_advisory_unlock(85421001)");
      } catch (error) {
        cleanupError = error;
      } finally {
        client.release(cleanupError);
      }
      if (cleanupError) throw cleanupError;
    }
  },
  prepare(text) {
    return {
      async get(...params) { return (await query(text, params)).rows[0]; },
      async all(...params) { return (await query(text, params)).rows; },
      async run(...params) {
        const isInsert = /^\s*INSERT\s+INTO\s+/i.test(text);
        const statement = isInsert && !/\bRETURNING\b/i.test(text)
          ? `${text.replace(/;\s*$/, "")} RETURNING *`
          : text;
        const result = await query(statement, params);
        const row = isInsert ? (result.rows[0] || {}) : {};
        return { ...row, changes: result.rowCount, lastInsertRowid: row.id };
      }
    };
  },
  async exec(text) { return query(text); },
  async close() { await pool.end(); }
};

function now() { return new Date().toISOString(); }

const schema = `
CREATE TABLE IF NOT EXISTS saved_submissions (
  key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, status INTEGER NOT NULL, response TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('OWNER','MANAGER','ACCOUNTANT','KITCHEN','WAITER')), station TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS people_accounts (
  id SERIAL PRIMARY KEY, full_name TEXT NOT NULL, username TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('OWNER','MANAGER','ACCOUNTANT','KITCHEN','WAITER')),
  created_by TEXT NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS people_accounts_username_unique ON people_accounts (lower(username));
ALTER TABLE people_accounts ADD COLUMN IF NOT EXISTS user_id TEXT GENERATED ALWAYS AS ('USR-' || id::text) STORED;
ALTER TABLE people_accounts ADD COLUMN IF NOT EXISTS password_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS people_accounts_user_id_unique ON people_accounts (user_id);
CREATE TABLE IF NOT EXISTS suppliers (id SERIAL PRIMARY KEY, name TEXT NOT NULL, source_type TEXT NOT NULL DEFAULT 'SUPPLIER', active INTEGER NOT NULL DEFAULT 1, category TEXT, bank_name TEXT, account_name TEXT, account_number TEXT, payment_instructions TEXT);
CREATE TABLE IF NOT EXISTS takeout_items (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, unit TEXT NOT NULL,
  unit_price NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  on_hand INTEGER NOT NULL DEFAULT 0 CHECK (on_hand >= 0), reorder_point INTEGER NOT NULL DEFAULT 0 CHECK (reorder_point >= 0),
  visible INTEGER NOT NULL DEFAULT 1, removed INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS takeout_items_name_unique ON takeout_items (lower(name));
CREATE TABLE IF NOT EXISTS stock_items (id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE, category TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'kg', item_type TEXT NOT NULL DEFAULT 'RAW' CHECK (item_type IN ('RAW','DISH')), on_hand DOUBLE PRECISION NOT NULL DEFAULT 0, reserved DOUBLE PRECISION NOT NULL DEFAULT 0, freezer DOUBLE PRECISION NOT NULL DEFAULT 0, reorder_point DOUBLE PRECISION NOT NULL DEFAULT 0, usual_price DOUBLE PRECISION NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS inventory_preferences (stock_item_id INTEGER PRIMARY KEY REFERENCES stock_items(id), visible INTEGER NOT NULL DEFAULT 1, removed INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS requests (id SERIAL PRIMARY KEY, reference TEXT NOT NULL UNIQUE, service TEXT NOT NULL, requested_by TEXT NOT NULL REFERENCES users(id), approved_by TEXT REFERENCES users(id), status TEXT NOT NULL DEFAULT 'DRAFT', notes TEXT, created_at TIMESTAMPTZ NOT NULL, approved_at TIMESTAMPTZ, received_by TEXT REFERENCES users(id), received_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS request_items (id SERIAL PRIMARY KEY, request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE, stock_item_id INTEGER NOT NULL REFERENCES stock_items(id), kilos DOUBLE PRECISION NOT NULL CHECK (kilos > 0), unit_price NUMERIC(16,2) CHECK (unit_price >= 0), description TEXT NOT NULL DEFAULT '', unit TEXT);
CREATE TABLE IF NOT EXISTS purchase_requests (id SERIAL PRIMARY KEY, reference TEXT NOT NULL UNIQUE, request_id INTEGER REFERENCES requests(id), supplier_id INTEGER REFERENCES suppliers(id), status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL', total_estimate DOUBLE PRECISION NOT NULL DEFAULT 0, prepared_by TEXT NOT NULL REFERENCES users(id), approved_by TEXT REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL, approved_at TIMESTAMPTZ, due_date DATE, invoice_description TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS payment_invoice_reads (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purchase_request_id INTEGER NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
  is_read BOOLEAN NOT NULL DEFAULT TRUE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, purchase_request_id)
);
CREATE TABLE IF NOT EXISTS purchase_items (id SERIAL PRIMARY KEY, purchase_request_id INTEGER NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE, stock_item_id INTEGER NOT NULL REFERENCES stock_items(id), kilos DOUBLE PRECISION NOT NULL CHECK (kilos > 0), estimated_price DOUBLE PRECISION NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS payments (id SERIAL PRIMARY KEY, reference TEXT NOT NULL UNIQUE, purchase_request_id INTEGER NOT NULL REFERENCES purchase_requests(id), amount DOUBLE PRECISION NOT NULL CHECK (amount >= 0), method TEXT NOT NULL CHECK (method IN ('CASH','BANK','GCASH')), status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL', prepared_by TEXT NOT NULL REFERENCES users(id), approved_by TEXT REFERENCES users(id), released_by TEXT REFERENCES users(id), proof_photo TEXT, created_at TIMESTAMPTZ NOT NULL, approved_at TIMESTAMPTZ, released_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS payment_price_adjustments (
  id SERIAL PRIMARY KEY,
  payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  purchase_request_id INTEGER NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
  purchase_item_id INTEGER REFERENCES purchase_items(id) ON DELETE SET NULL,
  original_price NUMERIC(16,2) NOT NULL CHECK (original_price >= 0),
  actual_paid_price NUMERIC(16,2) NOT NULL CHECK (actual_paid_price >= 0),
  reason_for_change TEXT CHECK (reason_for_change IN ('Market Fluctuation','Supplier Discount','Correction')),
  actor_id TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS deliveries (id SERIAL PRIMARY KEY, reference TEXT NOT NULL UNIQUE, purchase_request_id INTEGER REFERENCES purchase_requests(id), supplier_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'EXPECTED', eta TEXT, receipt_photo TEXT, notes TEXT, received_by TEXT REFERENCES users(id), quality_confirmed_by TEXT REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL, received_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS delivery_items (id SERIAL PRIMARY KEY, delivery_id INTEGER NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE, stock_item_id INTEGER NOT NULL REFERENCES stock_items(id), ordered_kilos DOUBLE PRECISION NOT NULL, accepted_kilos DOUBLE PRECISION NOT NULL DEFAULT 0, rejected_kilos DOUBLE PRECISION NOT NULL DEFAULT 0, condition TEXT NOT NULL DEFAULT 'PENDING');
CREATE TABLE IF NOT EXISTS inventory_ledger (id SERIAL PRIMARY KEY, stock_item_id INTEGER NOT NULL REFERENCES stock_items(id), action TEXT NOT NULL, kilos DOUBLE PRECISION NOT NULL, reference TEXT NOT NULL, actor_id TEXT NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL);
CREATE TABLE IF NOT EXISTS takeout_movements (
  id SERIAL PRIMARY KEY, takeout_item_id INTEGER NOT NULL REFERENCES takeout_items(id),
  action TEXT NOT NULL CHECK (action IN ('PREPARE','SERVE','ADJUSTMENT')), quantity INTEGER NOT NULL CHECK (quantity <> 0), unit TEXT NOT NULL,
  raw_stock_item_id INTEGER REFERENCES stock_items(id), raw_kilos DOUBLE PRECISION NOT NULL DEFAULT 0,
  cooked_kilos DOUBLE PRECISION CHECK (cooked_kilos > 0 AND cooked_kilos <= 1000000),
  actor_id TEXT NOT NULL REFERENCES users(id), note TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS batches (id SERIAL PRIMARY KEY, reference TEXT NOT NULL UNIQUE, stock_item_id INTEGER NOT NULL REFERENCES stock_items(id), dish_id INTEGER REFERENCES stock_items(id), raw_kilos DOUBLE PRECISION NOT NULL, cooked_kilos DOUBLE PRECISION NOT NULL, freezer_kilos DOUBLE PRECISION NOT NULL DEFAULT 0, service TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL);
CREATE TABLE IF NOT EXISTS service_logs (id SERIAL PRIMARY KEY, kind TEXT NOT NULL, stock_item_id INTEGER REFERENCES stock_items(id), kilos DOUBLE PRECISION NOT NULL DEFAULT 0, service TEXT, decision TEXT, reason TEXT, actor_id TEXT NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL, batch_id INTEGER REFERENCES batches(id));
CREATE TABLE IF NOT EXISTS bookings (id SERIAL PRIMARY KEY, reference TEXT NOT NULL UNIQUE, customer_name TEXT NOT NULL, headcount INTEGER NOT NULL, service_date TEXT NOT NULL, discount DOUBLE PRECISION NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'BOOKED', created_by TEXT NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL);
CREATE TABLE IF NOT EXISTS custody_receipts (id SERIAL PRIMARY KEY, receipt_number TEXT NOT NULL UNIQUE, source_type TEXT NOT NULL, source_reference TEXT NOT NULL, action TEXT NOT NULL, actor_id TEXT NOT NULL REFERENCES users(id), actor_role TEXT NOT NULL, station TEXT NOT NULL, device_id TEXT NOT NULL, items_json TEXT NOT NULL DEFAULT '[]', kilos DOUBLE PRECISION NOT NULL DEFAULT 0, condition TEXT, photo_path TEXT, correction_of INTEGER REFERENCES custody_receipts(id), created_at TIMESTAMPTZ NOT NULL);
CREATE TABLE IF NOT EXISTS reversals (receipt_id INTEGER PRIMARY KEY REFERENCES custody_receipts(id), created_at TIMESTAMPTZ NOT NULL);
CREATE TABLE IF NOT EXISTS reversible_entries (receipt_id INTEGER PRIMARY KEY REFERENCES custody_receipts(id), source_type TEXT NOT NULL, source_reference TEXT NOT NULL, UNIQUE (source_type, source_reference));
CREATE TABLE IF NOT EXISTS alerts (id SERIAL PRIMARY KEY, type TEXT NOT NULL, message TEXT NOT NULL, target_role TEXT NOT NULL, source_reference TEXT, status TEXT NOT NULL DEFAULT 'OPEN', created_at TIMESTAMPTZ NOT NULL, acknowledged_by TEXT REFERENCES users(id), acknowledged_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS audit_log (id SERIAL PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES users(id), action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, details_json TEXT NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL);
CREATE TABLE IF NOT EXISTS eod_reports (
  id SERIAL PRIMARY KEY, reference TEXT NOT NULL UNIQUE, submitted_by TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('WAITER','KITCHEN','ACCOUNTANT')), report_date DATE NOT NULL,
  service TEXT NOT NULL CHECK (service IN ('ALL','LUNCH','DINNER','CATERING')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb, status TEXT NOT NULL DEFAULT 'SUBMITTED'
    CHECK (status IN ('SUBMITTED','CORRECTION_REQUESTED','RESUBMITTED','REVIEWED')),
  reviewer_id TEXT REFERENCES users(id), reviewer_note TEXT, created_at TIMESTAMPTZ NOT NULL,
  reviewed_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL,
  UNIQUE (submitted_by, role, report_date, service)
);
CREATE TABLE IF NOT EXISTS eod_spoilage_entries (
  id SERIAL PRIMARY KEY,
  eod_report_id INTEGER NOT NULL REFERENCES eod_reports(id),
  service_log_id INTEGER NOT NULL REFERENCES service_logs(id),
  stock_item_id INTEGER NOT NULL REFERENCES stock_items(id),
  kilos DOUBLE PRECISION NOT NULL CHECK (kilos > 0 AND kilos < 'Infinity'),
  reason TEXT NOT NULL CHECK (trim(reason) <> ''),
  created_by TEXT NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL,
  UNIQUE (eod_report_id, service_log_id)
);
CREATE TABLE IF NOT EXISTS eod_report_revisions (
  id SERIAL PRIMARY KEY, eod_report_id INTEGER NOT NULL REFERENCES eod_reports(id),
  revision_number INTEGER NOT NULL CHECK (revision_number > 0), legacy_baseline BOOLEAN NOT NULL,
  report_snapshot JSONB NOT NULL, spoilage_snapshot JSONB NOT NULL, stock_snapshot JSONB,
  actor_id TEXT NOT NULL REFERENCES users(id), captured_at TIMESTAMPTZ NOT NULL,
  UNIQUE (eod_report_id, revision_number), UNIQUE (id, eod_report_id)
);
CREATE TABLE IF NOT EXISTS eod_review_events (
  id SERIAL PRIMARY KEY, eod_report_id INTEGER NOT NULL REFERENCES eod_reports(id),
  revision_id INTEGER NOT NULL, action TEXT NOT NULL CHECK (action IN ('correction','review')),
  reviewer_id TEXT NOT NULL REFERENCES users(id), note TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL,
  FOREIGN KEY (revision_id, eod_report_id) REFERENCES eod_report_revisions(id, eod_report_id)
);
`;

async function initialize() {
  applyPendingRestore();
  await db.exec(schema);
  await db.exec('ALTER TABLE takeout_movements ADD COLUMN IF NOT EXISTS cooked_kilos DOUBLE PRECISION CHECK (cooked_kilos > 0 AND cooked_kilos <= 1000000)');
  await db.exec(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
    ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('OWNER','MANAGER','ACCOUNTANT','KITCHEN','WAITER','ONLINE_MARKETING'));
    ALTER TABLE people_accounts DROP CONSTRAINT IF EXISTS people_accounts_role_check;
    ALTER TABLE people_accounts ADD CONSTRAINT people_accounts_role_check CHECK (role IN ('OWNER','MANAGER','ACCOUNTANT','KITCHEN','WAITER','ONLINE_MARKETING'));`);
  await db.exec("ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS item_type TEXT NOT NULL DEFAULT 'RAW' CHECK (item_type IN ('RAW','DISH')); ALTER TABLE batches ADD COLUMN IF NOT EXISTS dish_id INTEGER REFERENCES stock_items(id);");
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
  await require('./eod-history').installHistory(db);
  if (process.env.TONG_SKIP_SEED === "1") {
    if (process.env.TONG_DEMO === '1') await installPaymentDemo();
    return;
  }
  await db.exec(`UPDATE stock_items SET category = CASE WHEN category IN ('Seafood', 'Produce', 'Prepared', 'raw food') THEN 'raw food' ELSE 'grocery (food & non-food)' END WHERE category NOT IN ('raw food', 'grocery (food & non-food)')`);
  const users = [["owner-1","Tong Owner","OWNER","Owner PC"],["manager-1","Operations Manager","MANAGER","Manager PC"],["accountant-1","Receiving Accountant","ACCOUNTANT","Accountant PC"],["kitchen-1","Kitchen Lead","KITCHEN","Kitchen PC"],["waiter-1","Service Waiter","WAITER","Waiter PC"],["marketing-1","Online Marketing","ONLINE_MARKETING","Online Marketing"]];
  for (const user of users) await db.prepare("INSERT INTO users (id,name,role,station) VALUES (?,?,?,?) ON CONFLICT (id) DO NOTHING").run(...user);
  for (const setting of [["purchase_limit","5000"],["discount_limit","10"],["cutoff_time","20:00"],["approval_wait_minutes","30"],["escalation_minutes","30"]]) await db.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT (key) DO NOTHING").run(...setting);
  for (const supplier of [[1,"Pasil Seafood Market","MARKET"],[2,"Carbon Vegetable Market","MARKET"],[3,"Main Grocery Supplier","SUPPLIER"],[4,"Back-up Supplier","SUPPLIER"]]) await db.prepare("INSERT INTO suppliers (id,name,source_type) VALUES (?,?,?) ON CONFLICT (id) DO NOTHING").run(...supplier);
  await db.prepare("UPDATE suppliers SET name = 'Back-up Supplier' WHERE id = 4 AND name = 'Backup Supplier'").run();
  for (const item of [[1,"Shrimp","raw food",30,0,0,10,350],[2,"Fish","raw food",22,0,0,8,280],[3,"Vegetables","raw food",25,0,0,8,120],[5,"Rice","grocery (food & non-food)",40,0,0,10,25]]) await db.prepare("INSERT INTO stock_items (id,name,category,on_hand,reserved,freezer,reorder_point,usual_price) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING").run(...item);
  await db.exec("SELECT setval(pg_get_serial_sequence('suppliers','id'), COALESCE((SELECT MAX(id) FROM suppliers), 1), true); SELECT setval(pg_get_serial_sequence('stock_items','id'), COALESCE((SELECT MAX(id) FROM stock_items), 1), true);");
  if (process.env.TONG_DEMO === '1' || (process.env.npm_lifecycle_event === 'dev' && process.env.TONG_DEMO !== '0')) await installPaymentDemo();
  await require('./food-menu').installFoodMenu(db);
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

const ready = initialize().catch((error) => {
  error.message = `PostgreSQL initialization failed: ${error.message}`;
  throw error;
});

module.exports = { db, now, ready, pool };
