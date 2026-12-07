# Tong Seafood Buffet — Project Documentation

## 1. System Overview & Requirements

**Tong Seafood Buffet** is a station-based web application (PWA) and Database Management System (DBMS) built with Node.js, PostgreSQL, and vanilla HTML/CSS/JS (with ECharts for reporting).

### 1.1 Functional Requirements
- **User & Role Management:** Create, update, and authenticate staff accounts (`people_accounts`) with role-based access control (`OWNER`, `MANAGER`, `ACCOUNTANT`, `KITCHEN`, `WAITER`, `ONLINE_MARKETING`).
- **Inventory & Replenishment:** Track raw stock (`stock_items`), stock movements (`inventory_ledger`), kitchen supplies (`kitchen_supply_items`, `kitchen_supply_movements`), stock requests (`requests`, `request_items`), purchase requests (`purchase_requests`, `purchase_items`), and deliveries (`deliveries`, `delivery_items`).
- **Kitchen & Takeout Operations:** Manage cooked batches (`batches`), dish-to-ingredient mappings (`dish_ingredient_links`), and takeout items/movements (`takeout_items`, `takeout_movements`).
- **Table Bookings & Deposits:** Manage dining tables (`dining_tables`), reservations (`table_bookings`), booking settings (`booking_settings`), and SMS notifications (`booking_sms`). Bookings for 4+ guests hold seats for 30 minutes and require a 50% deposit.
- **Payments & Approvals:** Track supplier/booking payments (`payments`), purchase invoices (`purchase_invoices`, `purchase_invoice_items`), price history (`item_price_history`), and multi-step approvals (`approvals`).
- **End-of-Day (EOD) & Reporting:** Record EOD spoilage (`eod_spoilage_entries`), EOD reports/revisions (`eod_reports`, `eod_report_revisions`), and generate operational/financial reports.
- **Auditability:** Log all critical actions (`audit_log`) and support controlled reversals (`reversals`, `reversible_entries`).

### 1.2 Non-Functional Requirements
- **Performance:** Connection pooling via `pg` (`src/db.js`), indexed primary/foreign keys, and paginated queries (e.g., 8 rows per page for activity/approvals).
- **Security:** `scrypt` password hashing with random salts (`src/people.js`), parameterized SQL queries to prevent SQL injection, session-based authentication (`login_sessions`), login attempt tracking (`login_attempts`), and SHA-256 digesting for sensitive audit payloads.
- **Reliability:** Transactional database operations, input validation, and automated unit/integration tests (`npm test`).

---

## 2. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    people_accounts ||--o{ login_sessions : "has"
    people_accounts ||--o{ audit_log : "performs"
    people_accounts ||--o{ requests : "submits"
    people_accounts ||--o{ purchase_requests : "creates"
    people_accounts ||--o{ approvals : "reviews"

    stock_items ||--o{ inventory_ledger : "tracks"
    stock_items ||--o{ request_items : "requested in"
    stock_items ||--o{ purchase_items : "ordered in"
    stock_items ||--o{ delivery_items : "delivered as"
    stock_items ||--o{ dish_ingredient_links : "used in"
    stock_items ||--o{ item_price_history : "has price"

    requests ||--|{ request_items : "contains"
    purchase_requests ||--|{ purchase_items : "contains"
    suppliers ||--o{ purchase_requests : "supplies"
    suppliers ||--o{ deliveries : "fulfills"
    deliveries ||--|{ delivery_items : "contains"

    purchase_requests ||--o{ purchase_invoices : "billed by"
    purchase_invoices ||--|{ purchase_invoice_items : "line items"
    purchase_invoices ||--o{ payments : "paid via"

    dining_tables ||--o{ table_bookings : "reserved by"
    table_bookings ||--o{ booking_sms : "notifies"
    table_bookings ||--o{ payments : "deposit"

    takeout_items ||--o{ takeout_movements : "records"
    eod_reports ||--o{ eod_report_revisions : "revises"
    eod_reports ||--o{ eod_spoilage_entries : "includes"
```

---

## 3. Database Schema & Normalization

The PostgreSQL database (`tong_seafood_buffet`) contains **47 tables** defined in `snapshots/latest.sql` and `migrations/price-history.sql`.

### 3.1 Normalization Compliance
- **First Normal Form (1NF):** Every table has atomic column values and a defined primary key (`id`). Repeating groups (such as items in a request, purchase, delivery, or invoice) are separated into child tables (`request_items`, `purchase_items`, `delivery_items`, `purchase_invoice_items`).
- **Second Normal Form (2NF):** All non-key attributes are fully functionally dependent on the entire primary key. Junction/line-item tables reference their parent entities via foreign keys (`stock_item_id`, `request_id`, `purchase_request_id`, etc.) rather than duplicating parent attributes.
- **Third Normal Form (3NF):** Transitive dependencies are eliminated. Supplier details live in `suppliers`, user credentials/roles live in `people_accounts`, and historical item prices are isolated in `item_price_history` rather than stored redundantly on transaction rows.

### 3.2 Core Table Groups
| Domain | Tables |
| :--- | :--- |
| **Auth & Users** | `people_accounts`, `users`, `login_sessions`, `login_attempts`, `station_account_migrations` |
| **Inventory & Kitchen** | `stock_items`, `inventory_ledger`, `inventory_preferences`, `batches`, `dish_ingredient_links`, `kitchen_supply_items`, `kitchen_supply_movements`, `kitchen_handoff_reconciliations` |
| **Procurement** | `suppliers`, `requests`, `request_items`, `purchase_requests`, `purchase_items`, `deliveries`, `delivery_items`, `hermes_purchase_orders` |
| **Payments & Pricing** | `payments`, `purchase_invoices`, `purchase_invoice_items`, `payment_invoice_reads`, `payment_price_adjustments`, `item_price_history`, `custody_receipts` |
| **Bookings & Takeout** | `dining_tables`, `table_bookings`, `bookings`, `booking_settings`, `booking_sms`, `takeout_items`, `takeout_movements` |
| **EOD, Audit & System** | `eod_reports`, `eod_report_revisions`, `eod_review_events`, `eod_spoilage_entries`, `approvals`, `audit_log`, `alerts`, `reversals`, `reversible_entries`, `saved_submissions`, `service_logs`, `settings` |

---

## 4. User Manual

### 4.1 Logging In
1. Open the application in your browser (`http://localhost:3000`).
2. Select your station or enter your **username** and **password**.
3. The navigation bar adapts automatically to your assigned role.

### 4.2 Station Workflows
- **Owner (`OWNER`) / Manager (`MANAGER`):**
  - Review and approve/decline pending stock requests, purchase orders, and price changes in **Approvals**.
  - Manage staff accounts and roles in **People** (`OWNER` manages all roles; `MANAGER` manages staff roles).
  - View sales, inventory, and EOD analytics in **Reports**.
- **Accountant (`ACCOUNTANT`):**
  - Confirm supplier payments, track purchase order deadlines, and verify 50% table-booking deposits in **Payments**.
- **Kitchen (`KITCHEN`) / Waiter (`WAITER`):**
  - Log cooked batches, record takeout preparation/serving, submit stock replenishment requests, and log EOD spoilage.
- **Online Marketing (`ONLINE_MARKETING`) / Public:**
  - View table availability on the booking calendar, manage visible takeout, and create/manage table reservations (`table_bookings`).

---

## 5. Technical Documentation

### 5.1 Architecture
- **Backend:** Node.js (`>=22.5`) HTTP server (`src/server.js`) with modular domain handlers in `src/*.js`.
- **Database:** PostgreSQL (`pg` driver in `src/db.js`).
- **Frontend:** Static PWA assets in `public/` compiled to `dist/` via `scripts/build.js`.

### 5.2 Setup & Running Locally
1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env` with your PostgreSQL connection string:
   ```env
   DATABASE_URL=postgres://postgres:postgres@localhost:5432/tong_seafood_buffet
   ```
3. Start the development server (builds `dist/`, loads `snapshots/latest.sql` if needed, and starts on port `3000`):
   ```bash
   npm run dev
   ```
4. Run tests:
   ```bash
   npm test
   ```
