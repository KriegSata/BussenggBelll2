# Tong Seafood Buffet Operations

A fast, installable PWA for the Owner, Manager, Accountant, Kitchen, and
Waiter stations. The first release uses Node.js and the built-in SQLite driver
so it can run locally with no dependency installation.

## Run locally

```powershell
npm run build
npm start
```

Open <http://localhost:3000>. No login is required. The workspace starts at the
Kitchen station and remembers the selected station, task, and service on this
device. The application stores its database in `data/tong.db`.

## Station workspace

- One task at a time, large touch targets, decimal quantity entry, and visible
  keyboard focus. Use Tab to move between fields and Enter to submit the form.
- Quantities start blank. Dish selection and service context stay ready for the
  next entry; unsaved drafts are kept separately for each station and task.
- Receiving uses a food field with dropdown suggestions and manual typing. Add
  rows for mixed deliveries. Unlisted names create stock items in the Other
  category when the delivery is saved; existing names are matched without case
  sensitivity. Duplicate food rows must be combined before saving.
- Save feedback stays visible with Undo. Recent activity offers undo for eligible
  entries and linked correction notes for records that need explanation.
- Undo reverses accepted delivery stock or a cooking batch atomically and retains
  the original receipt. Service undo excludes the event from waste totals. Stock
  reversals are conservatively blocked after later handoffs or reservations.
  Draft requests can be cancelled until they progress to approval.
- Correction notes do not change stock; inventory staff must reconcile quantity
  changes when a safe reversal is unavailable.
- A disconnected or uncertain save keeps its payload and submission key. Retry
  checks the same submission, preventing duplicate stock movements even if the
  original response was lost. Pending entries are locked until resolved. Offline
  drafts are not automatically submitted.
- Device storage preserves drafts across reloads. If browser storage is disabled,
  drafts and retry keys survive only while the page remains open.

The open station picker selects a seeded workflow role using `x-user-id`; it is
not authentication. Entries identify the selected station and device, not a
verified staff member. Existing seeded names in historical API records are demo
labels. All stations are freely selectable in this kiosk model.

Run `npm test` for isolated API tests, including duplicate submissions, reversal
integrity, validation, and request status conflicts. Tests use a temporary
database and leave `data/tong.db` untouched. `TONG_DATA_DIR` can also point a local
server at a separate data directory for demonstrations.

## Reports and exports

Owner, Manager, and Accountant stations have a **Reports** tab using the existing
workspace layout. Choose a period and select **Apply period**. Daily means today,
weekly means the last 7 calendar days, and monthly means the last 30 calendar days,
including today in Asia/Manila.

Reports include waste by dish and date, raw stock used in cooking, supplier delivery
quality, purchase estimates and released payments, request fulfillment times,
estimated food cost by service, and a two-week demand forecast. Undone deliveries,
batches, and service events are excluded. Inventory turnover is raw kilos used
divided by current stock on hand, not an accounting turnover ratio; no ratio is
shown when stock is zero. Supplier quality is the percentage of deliveries with
no rejected kilos over the last 90 days.

Purchase totals use approval dates and payment totals use release dates. Variance
compares approved purchases in the selected period against their lifetime released
payments. Fulfillment averages cover completed requests created in the period.
Food cost uses current usual prices and is an estimate. Forecasts average display
and refill logs over all 30 days, including days with no entries; freezer transfers
are excluded. Record each serving once to avoid overstating demand. Forecasts use
logged kilos as a planning estimate without converting cooked kilos to raw stock.

Use **Print reports** to print the displayed report. Choose an export type and
select **Download CSV** for waste, inventory, purchases, or payments. Inventory
exports current stock; the other exports include records created during the
selected period. Empty exports still contain column headers.

## Backups and recovery

Owner and Manager stations have a **Backups** tab to create and download database
snapshots. Only Owner can stage a restore. Restores replace records with the
selected snapshot on the next server start, after validation and a safety backup
of the current database. Stop other server processes using the same database
before restarting. A staged restore cannot be replaced by another pending restore.

Backups include committed SQLite WAL data and are stored in `data/backups`, or
`backups` under `TONG_DATA_DIR`. Keep downloaded copies on another device for
protection against loss of this computer.

```powershell
npm run backup
npm run backup:list
node scripts/backup.js restore <backup-filename>
```

The CLI restore also stages the snapshot for the next server restart. It validates
database integrity, record references, and core application tables before staging.

Run `npm run backup:schedule` as a separate long-running process for an immediate
backup followed by daily backups. Configure `BACKUP_INTERVAL_HOURS` and `BACKUP_KEEP`
before starting it (defaults: 24 hours and 30 scheduled snapshots). Retention applies
only to scheduled snapshots; manual and pre-restore safety snapshots are preserved.
This process must stay running for scheduled backups to occur.

## Included workflows

- Kitchen requests in kilos and Manager approval.
- Available, reserved, catering-held, freezer, and reorder-point inventory.
- Shortage-driven purchase requests and delivery recording.
- Accepted-only receiving and payment/three-way-match status tracking.
- Cooking, freezer, display, leftover, and catering event logs.
- Immutable one-tap custody acknowledgement receipts.
- Audit trail, dashboard summaries, reports, backups, and a printable
  custody history.

## Optional Telegram alerts

Set both variables before starting the server to forward newly-created
exception alerts to Telegram:

```powershell
$env:TELEGRAM_BOT_TOKEN = "replace-with-bot-token"
$env:TELEGRAM_CHAT_ID = "replace-with-chat-id"
npm start
```

Without these variables, alerts are recorded in SQLite. Approvals are handled
through the dedicated Approvals tab. Never commit the token to the repository.

## Key API routes

- `GET /api/dashboard`, `/api/inventory`, `/api/alerts`, `/api/custody`
- `POST /api/requests`, `/api/requests/:id/approve`, `/api/requests/:id/reserve`
- `POST /api/purchases`, `/api/purchases/:id/approve`
- `POST /api/deliveries` — records accepted kilos and creates a custody receipt
- `POST /api/custody`, `/api/custody/:id/correct`, `/api/custody/:id/undo`
- `POST /api/payments`, `/api/payments/:id/approve`, `/api/payments/:id/release`
- `POST /api/batches`, `/api/service-logs`, and `/api/bookings`
- `GET /api/reports/waste`, `/api/reports/inventory-turnover`, `/api/reports/supplier-performance`
- `GET /api/reports/cost-tracking`, `/api/reports/fulfillment-times`, `/api/reports/service-cost`, `/api/reports/forecast`
- `GET /api/reports/export?type=waste&period=monthly`
- `GET /api/backups`, `/api/backups/download?name=<filename>`
- `POST /api/backups`, `/api/backups/restore`

Send an `Idempotency-Key` header on POST requests to persist the response together
with the transaction. Repeating the same key and payload returns the saved
response; reusing a key with different data returns a conflict.
