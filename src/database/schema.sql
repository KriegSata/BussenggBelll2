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
CREATE TABLE IF NOT EXISTS kitchen_supply_items (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('CLEANING','PACKAGING','FUEL','OTHER')),
  unit TEXT NOT NULL,
  usual_price NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (usual_price >= 0),
  reorder_point NUMERIC(16,3) NOT NULL DEFAULT 0 CHECK (reorder_point >= 0 AND reorder_point <= 1000000),
  storeroom_on_hand NUMERIC(16,3) NOT NULL DEFAULT 0 CHECK (storeroom_on_hand >= 0 AND storeroom_on_hand <= 1000000),
  kitchen_on_hand NUMERIC(16,3) NOT NULL DEFAULT 0 CHECK (kitchen_on_hand >= 0 AND kitchen_on_hand <= 1000000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS kitchen_supply_items_name_unique ON kitchen_supply_items (lower(name));
CREATE TABLE IF NOT EXISTS kitchen_supply_movements (
  id SERIAL PRIMARY KEY,
  supply_item_id INTEGER NOT NULL REFERENCES kitchen_supply_items(id),
  action TEXT NOT NULL CHECK (action IN ('RECEIVE','ISSUE','RETURN','USE','WASTE')),
  quantity NUMERIC(16,3) NOT NULL CHECK (quantity > 0 AND quantity <= 1000000),
  unit TEXT NOT NULL,
  storeroom_delta NUMERIC(16,3) NOT NULL,
  kitchen_delta NUMERIC(16,3) NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  note TEXT NOT NULL DEFAULT '',
  batch_reference TEXT,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS kitchen_supply_movements_recent ON kitchen_supply_movements (created_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS requests (id SERIAL PRIMARY KEY, reference TEXT NOT NULL UNIQUE, service TEXT NOT NULL, requested_by TEXT NOT NULL REFERENCES users(id), approved_by TEXT REFERENCES users(id), status TEXT NOT NULL DEFAULT 'DRAFT', notes TEXT, created_at TIMESTAMPTZ NOT NULL, approved_at TIMESTAMPTZ, received_by TEXT REFERENCES users(id), received_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS request_items (id SERIAL PRIMARY KEY, request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE, stock_item_id INTEGER NOT NULL REFERENCES stock_items(id), kilos DOUBLE PRECISION NOT NULL CHECK (kilos > 0), unit_price NUMERIC(16,2) CHECK (unit_price >= 0), description TEXT NOT NULL DEFAULT '', unit TEXT);
CREATE TABLE IF NOT EXISTS purchase_requests (id SERIAL PRIMARY KEY, reference TEXT NOT NULL UNIQUE, request_id INTEGER REFERENCES requests(id), supplier_id INTEGER REFERENCES suppliers(id), status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (status IN ('PENDING_APPROVAL','HELD','DECLINED','APPROVED','PENDING_PAYMENT','PARTIAL','PAID')), total_estimate DOUBLE PRECISION NOT NULL DEFAULT 0, prepared_by TEXT NOT NULL REFERENCES users(id), approved_by TEXT REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL, approved_at TIMESTAMPTZ, due_date DATE, invoice_description TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS approvals (
  id SERIAL PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES purchase_requests(id),
  requested_by TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  original_price NUMERIC(16,2) NOT NULL CHECK (original_price >= 0),
  requested_price NUMERIC(16,2) NOT NULL CHECK (requested_price >= 0),
  quantity DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  status TEXT NOT NULL DEFAULT 'Pending',
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS approvals_pending_recent ON approvals (created_at DESC, id DESC) WHERE status = 'Pending';
CREATE TABLE IF NOT EXISTS payment_invoice_reads (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purchase_request_id INTEGER NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
  is_read BOOLEAN NOT NULL DEFAULT TRUE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, purchase_request_id)
);
CREATE TABLE IF NOT EXISTS purchase_items (id SERIAL PRIMARY KEY, purchase_request_id INTEGER NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE, stock_item_id INTEGER NOT NULL REFERENCES stock_items(id), kilos DOUBLE PRECISION NOT NULL CHECK (kilos > 0), estimated_price DOUBLE PRECISION NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS payments (id SERIAL PRIMARY KEY, reference TEXT NOT NULL UNIQUE, purchase_request_id INTEGER NOT NULL REFERENCES purchase_requests(id), amount DOUBLE PRECISION NOT NULL CHECK (amount >= 0), paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (paid_amount >= 0), method TEXT NOT NULL CHECK (method IN ('CASH','BANK','GCASH')), status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL', prepared_by TEXT NOT NULL REFERENCES users(id), approved_by TEXT REFERENCES users(id), released_by TEXT REFERENCES users(id), proof_photo TEXT, created_at TIMESTAMPTZ NOT NULL, approved_at TIMESTAMPTZ, released_at TIMESTAMPTZ);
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

ALTER TABLE purchase_items ADD COLUMN IF NOT EXISTS draft_price NUMERIC(16,2) CHECK (draft_price IS NULL OR draft_price >= 0);

CREATE TABLE IF NOT EXISTS kitchen_handoff_reconciliations (
  id SERIAL PRIMARY KEY, report_date DATE NOT NULL, service TEXT, stock_item_id INTEGER NOT NULL REFERENCES stock_items(id),
  released_kilos DOUBLE PRECISION NOT NULL, received_kilos DOUBLE PRECISION NOT NULL,
  discrepancy_kilos DOUBLE PRECISION NOT NULL, trigger_receipt_id INTEGER NOT NULL REFERENCES custody_receipts(id),
  created_at TIMESTAMPTZ NOT NULL
);
