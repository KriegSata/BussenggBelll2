# Tong Seafood Buffet Operations

A fast, installable PWA for the Owner, Manager, Accountant, Kitchen, and
Waiter stations. The server uses PostgreSQL through the `pg` npm package.

## Run locally

```powershell
npm install
npm run build
$pgCredential = Get-Credential -UserName postgres -Message "Enter your PostgreSQL password"
$pgPassword = [Uri]::EscapeDataString($pgCredential.GetNetworkCredential().Password)
$env:DATABASE_URL = "postgresql://postgres:${pgPassword}@localhost:5432/tongsbuffet"
npm start
```

Open <http://localhost:3000>. No login is required. The workspace starts at the
Kitchen station and remembers the selected station, task, and service on this
device. The application stores its data in PostgreSQL. `DATABASE_URL` is required; use
`PGSSL=disable` for a local non-TLS PostgreSQL instance.

Set `TONG_DEMO=1` in the local environment to seed a repeatable payment-dashboard demo
with pending invoices, supplier payment details, and completed payment history. The
seed is safe to run more than once. Set `TONG_DEMO=0` to disable it.

## Shared development snapshot

`main` is the authoritative development dataset. The designated source is Kael's current PC, operated by GitHub user `@KriegSata`. There is one tracked snapshot: `snapshots/latest.sql`. Read [AGENTS.md](AGENTS.md) before changing this workflow.

The snapshot contains all application schema objects and records in PostgreSQL's `public` schema, including accounts/password hashes, stock, requests, payments, audit records, and saved submissions. It excludes uploaded receipt/proof files and PostgreSQL server credentials/roles. Database references to excluded files are retained, so those attachments may be unavailable on another machine.

### Source PC

With `DATABASE_URL` set to the existing **development** database, run once:

```powershell
npm run snapshot:source
npm start
```

This captures the existing database and creates an ignored `.snapshot-local.json` containing `{"mode":"source"}`. Successful application POST requests schedule an export. Rapid inputs are grouped for up to two seconds; exports run one at a time, and changes arriving during an export trigger another export. The previous SQL file stays intact if export fails. Export errors appear in the server terminal and do not undo saved data.

Before publishing, run `npm run snapshot:capture` to flush the current database state into the latest file, inspect the diff, then commit and push through the authorized owner workflow. No automatic commits or pushes occur. Direct SQL edits require this manual capture. Graceful server shutdown flushes queued work; a forced process kill may require a manual capture afterward.

### Other machines

Create a dedicated local PostgreSQL database, set `DATABASE_URL`, pull the repository and run `npm start` (or `npm run dev`). The default mode is `replica`:

1. Before starting the server, compare the pulled snapshot's SHA-256 with this database's last-applied marker.
2. If changed, export the current local database to ignored `.local-snapshot/before-restore.sql`, then replace the application schema in one transaction. A failed restore rolls back and leaves the marker unchanged.
3. If unchanged, preserve local edits. Subsequent successful inputs export only ignored `.local-snapshot/latest.sql`.

The local database must already exist. PostgreSQL client tools (`pg_dump` and `psql`) must be available; Windows installations under Program Files/PostgreSQL are detected automatically. Set `PG_BIN` for a custom installation. Use a PostgreSQL client version compatible with the source dump and target server (prefer the same major version on every machine).

Local records are **replaced, not merged**, when a newer authoritative snapshot is pulled and the app restarts. Pulling while the server is running does not restore immediately. Ignore `.local-snapshot/` and `.snapshot-local.json`; never commit either. Other machines must not run `snapshot:source` or commit their local exports. `npm run snapshot:restore` performs the same changed-snapshot restore manually; stop the server first. `TONG_SNAPSHOT_MODE=off` opts an independent development database out of this workflow.

### Repository protection and VPS transition

`main` requires a pull request with one approval and code-owner review. New commits dismiss stale approvals; conversations must be resolved. Force pushes and deletion are blocked. `.github/CODEOWNERS` assigns snapshot and workflow changes to `@KriegSata`. The repository administrator retains bypass access to publish the authoritative snapshot, including owner-authored updates that cannot be self-approved. Other contributors must use their own GitHub accounts: protection applies to identities, not PCs. Do not share the owner's credentials.

README/AGENTS.md are guidance; GitHub branch protection is the enforcement. CODEOWNERS takes effect after that file reaches `main`.

On the VPS, set `NODE_ENV=production`. This unconditionally disables shared-snapshot restoration and automatic export. All clients then use the shared deployed database. Keep production backups independent of this temporary development workflow.

## Station workspace

### Automatic two-week replenishment

Cooking and takeout preparation deduct raw ingredients, then check available stock against the item's reorder point. If it is at or below that point, a tentative replenishment request is calculated from **raw usage in the last 30 Cebu calendar days**, including zero-activity days:

`quantity = round up(max(0, (raw usage / 30 × 14) − available stock − approved quantities still on order))`

Reversed cooking is excluded. Display/refill and freezer transfers do not count as a second raw consumption. The same raw-usage calculation powers Reports → Demand forecast. Incoming stock is counted once: linking a delivery to its approved purchase reduces the outstanding order quantity as it increases on-hand stock.

There is at most one pending automatic request per ingredient. Further consumption updates its tentative quantity and supporting figures. Receiving or undoing stock can cancel a draft that is no longer needed. New items with no usage have no demand forecast; the system does not invent a purchase quantity from the threshold alone.

Owner/Manager reviews the request in Approvals, can change the quantity and optionally choose the buying company from the active supplier/company list, then approves or declines it. Approval creates an authorized purchase order and a `hermes_purchase_orders` outbox record in the same transaction. It does not reserve existing stock. Manual stock requests retain their existing allocation/reservation workflow.

**Hermes is a placeholder only.** `src/hermes-connector.js` makes no network requests. Orders remain `AWAITING_CONNECTOR`, shown as “Awaiting Hermes connection,” until VPS integration is implemented. The future worker must require a buying company, use the purchase ID as the idempotency key, and record `SENT` only after Hermes acknowledges delivery. Approval here does not mean the order was sent.

### Company invoices, advances and deadlines

Payments → Purchase orders & payment deadlines lists approved orders and their items, company, outstanding balance, deadline, invoice status and Hermes status. A missing deadline is explicitly shown; an outstanding payment or pending invoice past its deadline is marked overdue.

Accountants may record a **cash advance** against an approved purchase before its invoice arrives. A payment/invoice deadline is required for new advance/invoice entries. Invoice payments require a recorded digital invoice. Use Record invoice to save the invoice number, total, deadline, and a PDF/PNG/JPEG/WebP attachment up to 1 MB; the invoice may also be recorded before payment. Existing authorized-purchase limits (including the 5% allowance) and Accountant release controls remain in effect. The system logs advance preparation, releases, invoice recording and invoice updates in audit history. Older records are marked internally as legacy and can have no deadline.

Only released money reduces the displayed amount outstanding. Before an invoice is recorded, that amount uses the purchase estimate; afterward it uses the invoice total. Declined payments do not consume the authorization limit. Uploaded invoice files live in ignored `data/invoices/`; snapshot data retains invoice records and file references but excludes the attachments. Other machines can see the invoice details while the file itself may be unavailable.

Record invoice also captures the invoice date, optional Cebu time, quantity and actual unit price for each purchased item. Set quantity to zero to omit an item. Separate fees or discounts adjust the invoice total but do not change ingredient prices. Item lines plus that adjustment must match the total; quantities cannot exceed the order. Updating an invoice replaces its saved item lines and records the change in audit history.

Reports → Cost tracking & variance compares estimated and actual invoice costs for the same invoiced quantities. Click an inventory item for a unit-price graph: Week covers seven days, Month covers thirty days, and Year covers twelve calendar months through today in Cebu. The Apache ECharts time-series graph uses its SVG renderer to show an orange actual-price line and each invoice’s saved estimate as a dashed line, with a snapping crosshair and date/time and price tooltip. Month is the default. Arrow keys also inspect points, and the always-visible Price history table lists invoice dates, actual prices and attachment download links. The date/location button opens the period selector. A navy hero card above the graph shows the latest Purchase cost per unit with an up/down comparison to the preceding purchase; stacked cards alongside show Total cost with purchased kilograms and Total wastage recorded against the selected item. Cost, quantities, and wastage follow the graph period. Cost and purchased weight use invoice dates, while wastage uses Cebu discard dates and excludes undone entries. Items measured in non-weight units show their quantity and “Weight not recorded” rather than an invented kilogram value. Dates without an entered time are placed at the start of the date and explicitly labeled “time not recorded.” Apache ECharts is bundled locally during the build and cached for offline use. Missing dates and older invoices without itemized prices remain empty until actual prices are entered through Update invoice. Payments are never allocated as a substitute for actual item prices. Separately entered fees and discounts are excluded from item comparisons.

Prepared dishes and raw stock are separate lists. **Stock on hand**, receiving,
and stock requests contain raw materials and supplies. The supplied 20-item Food
Menu contains prepared dishes; these names have no editable raw-stock balance.
Kitchen selects a prepared dish and its raw-material input when logging cooking.
Cooked batches, display, standby, and cooked freezer quantities use the prepared
dish name. Manage inventory can add or rename either type; choose Item type when
adding. The menu is installed once on server restart so later renames are retained.

Only Manager and Admin (the Owner role) create, approve, return, cancel, reserve,
and complete stock requests. Kitchen, Waiter, and Accountant stations do not have
the Request stock task. Either Manager or Admin can complete an existing request,
including requests previously created by Kitchen.

**Overide → Request stock** uses a catalog table to add item rows. Edit each
description and unit price, and type a positive whole-number quantity in the
displayed stock unit. Line totals and the summary update as you type. Submit
Request saves all rows as a draft in the existing request workflow, ready for
future processing changes. Prices default to the latest stock or purchase request
price (excluding cancelled stock requests and held purchases), then the configured
inventory price. Restart the server after updating to add the pricing columns;
older requests retain their quantities and show no cost when their price is unknown.

Stock is separated into **Raw food** and **Grocery (food & non-food)** buckets.
Choose a bucket for each delivery item; existing items retain their bucket unless
you change it while receiving. Existing Seafood, Produce, and Prepared categories
move to Raw food on startup; other legacy categories move to Grocery.

Manager and Admin (Owner) can open **Manage inventory** beside **Refresh stock** to add or edit
items, change buckets, use the eye icon to show/hide items, and drag the grip to
reorder within a bucket. Focus the grip and use Up/Down arrows for keyboard ordering.
These preferences are saved in PostgreSQL and shared across stations. Hidden
items leave the overview display but remain selectable for daily operations.
Remove takes an item out of active lists without deleting stock history; use
Restore to bring it back. Ice and water cannot be added as tracked stock.

Quantity adjustments require a reason, cannot go below reserved stock, and create
inventory ledger and audit entries. Restart the server after updating to create
the inventory preferences table automatically.

The Kitchen station's **Kitchen stock** page shows current tracked food stock and
separately tracks supplies such as cleaning products, packaging, and fuel. Food
ingredient use remains recorded through **Log cooking**. Owner/Manager can add
supply items and record restocks into the storeroom; Kitchen can issue supplies
to the kitchen, return usable items, record use, or log waste/damage. Each movement
records the quantity, staff member, time, and optional note; a note is required
for restocks and waste. New catalog items start with zero quantity, so record the
physical count as a restock rather than guessing an opening balance. Plastic bag
(M) and Zonrox can be added once their units and prices are confirmed.

- One task at a time, large touch targets, decimal quantity entry, and visible
  keyboard focus. Use Tab to move between fields and Enter to submit the form.
- Quantities start blank. Dish selection and service context stay ready for the
  next entry; unsaved drafts are kept separately for each station and task.
- In Log service, Waiter, Manager, and Owner can select a kitchen cooked batch
  and display all or part of its standby quantity. Cooked batches shows cumulative
  display, remaining standby, freezer, and validity (cooked = display + standby +
  freezer). Display all standby fills the amount; Save display records it. Use
  Refresh batches to see another station's latest entries. Undo restores standby.
  Legacy service logs without a batch link do not change batch allocation totals.
  Restart the server after this update to add the service-log batch link.
- Admin (Owner) and Manager have a **Dish status** page with separate Display,
  Standby, and Freezer columns for each cooked batch, alongside dish, service,
  batch reference, and cooking time. Refresh dishes loads the latest saved
  allocations, including display reversals. Display is cumulative food sent to
  service, rather than a live measurement of food remaining on the buffet.
- Receiving uses a food field with dropdown suggestions and manual typing. Add
  rows for mixed deliveries. Unlisted names create stock items in the Other
  category when the delivery is saved; existing names are matched without case
  sensitivity. Duplicate food rows must be combined before saving.
- Save feedback stays visible with Undo. Recent activity offers undo for eligible
  entries and linked correction notes for records that need explanation.
- Recent activity filters the latest 200 receipts by user ID and name, action, service
  (Lunch, Dinner, or Catering), and inclusive date/time range. Filters combine;
  Clear filter restores all loaded receipts. People and actions cover every job
  recorded in receipt history, including service events, cooking, deliveries,
  purchase approvals, payments, undo, and corrections. Each receipt shows its
  actor and, for service or cooking records, its service.
  Selecting a user narrows Action to that person's recorded work and
  clears incompatible selections. All people or Clear filter restores all choices.
  Person shows names; the former Job field shows user IDs with names. Both
  selectors stay synchronized when choosing a person.
- Undo reverses accepted delivery stock or a cooking batch atomically and retains
  the original receipt. Service undo excludes the event from waste totals. Stock
  reversals are conservatively blocked after later handoffs or reservations.
  Draft requests can be cancelled until they progress to approval.
- Correction notes do not change stock; inventory staff must reconcile quantity
  changes when a safe reversal is unavailable.
- A disconnected or uncertain save keeps its payload and submission key. Retry
  checks the same submission, preventing duplicate stock movements even if the
  original response was lost. Submitted entries upload automatically in order
  when the server becomes reachable (on reconnect or the 30-second health check).
  They retain the original station and submission ID across reloads. The offline
  status card shows the queued count and offers Retry upload. A server rejection
  pauses the queue and keeps the data for correction in its original station.
  Unsaved drafts are not automatically submitted.
- Device storage preserves drafts across reloads. If browser storage is disabled,
  drafts survive only while the page remains open; submitting is blocked rather
  than claiming an entry was safely cached. Keep or reopen the app to synchronize;
  uploads do not run after the browser is closed. Clearing browser data removes
  unsent entries. Last-loaded forms, inventory, batches, purchases, and payments
  can reopen from the device cache during interruptions and show an offline label.
  Database backup creation and restores still require a live server connection.

The open station picker selects a seeded workflow role using `x-user-id`; it is
not authentication. Entries identify the selected station and device, not a
verified staff member. Existing seeded names in historical API records are demo
labels. All stations are freely selectable in this kiosk model.

Run `npm test` for the API, migration, and backup recovery tests. Set `DATABASE_URL`
to a PostgreSQL server using an account with `CREATE DATABASE` permission, and put
`pg_dump` and `pg_restore` on `PATH`. Each integration test file creates and removes
its own disposable database; the supplied database is not modified. Migration
tests use temporary SQLite fixtures. `TONG_DATA_DIR` selects the legacy SQLite
source and backup directory.

## Takeout

Overview includes a separate takeout availability table with quantity, kind, unit,
price and availability status. It starts with five foods; Show all expands it.
Column headings sort the table. Excel and Print / Save PDF open a checklist of
related stock categories and an inclusive Cebu date range. Exports include all
items in selected categories, regardless of the five-row display limit. Balances
and prices are current; dates filter the accompanying stock movements.

Owner and Manager use **Manage takeout foods** to add Bilao varieties, party trays,
packed meals or any other food kind. Each food has its own counting unit and price.
The popup supports editing, quantity corrections with a reason, hide/show,
remove/restore, and drag or keyboard ordering. Food with remaining stock must be
served or adjusted before removal. Hidden food remains selectable in Kitchen but
is excluded from the public availability view.

Kitchen opens **For takeout** to prepare food or record servings. Preparation
records a separate takeout cooking entry: it deducts the selected raw ingredient
(in kilograms) and increases the ready quantity in the food's own units. Serving
reduces only ready takeout quantity and requires the total cooked weight served
in kilograms for reporting. Quantities are positive whole units; serving
more than available is rejected. Raw cooking use appears in inventory turnover,
and both actions have receipts in Recent activity under the Takeout service filter.

**Online Marketing** is a read-only role with access to takeout Overview, prices,
Excel and printing. Owner and Manager can assign it in Add people. The current
station picker includes Online Marketing for preview; account login integration
remains pending. Takeout availability refreshes every 30 seconds while open.

## Reports and exports

Payments supports inclusive From/To date filters in Cebu (UTC+8), an exact amount
filter, and a Cash/Bank/GCash method filter. It displays five records per page
with Previous/Next buttons. Accountant opens the entry form using Record payment;
the form starts closed. The Approved purchase field
accepts typing to match a purchase reference or supplier; reference prefixes rank
first. Select a suggested reference before recording a payment. Date filtering
runs before pagination, so older matching payments remain accessible.

Owner, Manager, and Accountant stations have a **Reports** tab using the existing
workspace layout with the blue, white and orange report palette. The **Week / Month /
Quarter / Custom** toggle applies immediately. Week, Month and Quarter cover the
last 7, 30 and 90 calendar days including today in Cebu (UTC+8). Custom dates are
inclusive. Each KPI compares with the immediately preceding equal number of days.
The dashboard refreshes every minute while visible and shows its update age;
automatic updates preserve review notes. Waste increases and pending EODs appear
in the alert banner, with a link to pending reviews for Owner and Manager.

The KPI order is discarded waste, total kilos out, estimated purchases, and payments
released. Total kilos out sums cooked DISPLAY/REFILL service logs and weighed SERVE
takeout entries; preparation, raw input, freezer transfers and discarded leftovers
are excluded. Legacy takeout entries without weights are counted separately and
identified on the card rather than converting food portions into kilograms.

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

Every export and print button opens a selection popup. Choose related sections
and a From/To date range before preparing the file. Reports offers KPI totals,
waste, stock, purchases, payments, turnover, supplier performance, costs,
fulfillment, service estimates, forecasts and (for supervisors) staff EOD reports.
Multiple selections produce one CSV or Excel workbook. Print / Save PDF prepares
a separate document without rearranging the dashboard. Empty sections retain
their headings. Exports use inclusive Cebu dates; current stock balances and
prices are labeled separately from dated stock movements. Forecast and supplier
exports use the selected range even though their dashboard cards use fixed windows.

Recent Activity prints all matching receipts in the selected range. EOD printing
uses the selected station and service, with a choice of totals, recorded activity,
saved submission details, and deliveries or spoilage. Unsaved EOD form edits are
not included. Backup downloads offer a checklist of saved snapshots; dates filter
snapshot creation dates, and multiple snapshots download together as a ZIP.

## Backups and recovery

Owner and Manager stations have a **Backups** tab to create and download database
snapshots. Only Owner can stage a restore. Restores replace records with the
selected snapshot on the next server start, after validation and a safety backup
of the current database. Stop other server processes using the same database
before restarting. A staged restore cannot be replaced by another pending restore.

Backups are PostgreSQL custom-format dumps created with `pg_dump` and stored in
`data/backups`, or `backups` under `TONG_DATA_DIR`. `pg_dump` and `pg_restore`
must be installed. Windows installations under Program Files/PostgreSQL are detected
automatically; for a custom installation, set `PG_BIN` to its `bin` directory
(or add it to `PATH`). Backup commands load connection settings from `.env`.
Keep downloaded copies on another
device for protection against loss of this computer.

```powershell
npm run backup
npm run backup:list
node scripts/backup.js restore <backup-filename>
```

The CLI restore stages a custom-format dump for the next server restart.
`pg_restore` replaces the configured database on startup. Restores require a
working `DATABASE_URL`; stop other writers first.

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

## EOD spoilage links

Waiter and Kitchen stations can generate EOD for a Cebu calendar date and service,
then select their previously recorded spoilage entries. Manual Leftover controls
have been removed from Log service. The backend still supports existing discard
logs and EOD links, but this branch does not generate new leftover logs automatically.
Only your non-reversed discard logs for that date and service are selectable.
All services includes every service on that date.

Existing spoilage descriptions and waste notes remain available. They are never
automatically converted into quantities. Linked waste entries show their dish,
quantity, reason and source reference in staff EOD, printed submitted EOD, and the
Manager/Owner review inbox. If an entry is subsequently undone, the saved report
marks it reversed; a correction excludes that unavailable entry.

EOD links reference operational waste already counted by the waste report. Linking
the same event to both Lunch and All services does not count it twice or change
stock balances. A correction can replace or clear the selected links. Earlier
submission revisions are not yet retained; that is the next integration phase.

Server startup adds `eod_spoilage_entries` to PostgreSQL without rewriting existing
reports. Before deploying, create a backup, stop the server, update the code and
restart with `npm start`. Existing `pg_dump`/`pg_restore` backups include the table.
Restoring a PostgreSQL archive from before this table was added also needs `psql`
on PATH; its cleanup and restore run in one transaction. Failed restores preserve
the live data and the staged archive, and a pre-restore safety backup is retained.

`GET /api/eod?date=YYYY-MM-DD&service=LUNCH` returns `spoilageOptions` and
`submission.spoilage` when a saved report exists. `POST /api/eod` accepts
`{ date, service, payload, spoilageLogIds: [12, 15] }`. Send only service-log IDs;
the server derives item, quantity and reason. An explicit empty list clears links
on an approved correction; omitting the list preserves existing links for older
clients. Invalid IDs or duplicates return 400; unavailable or mismatched logs
return 409. Accountant EOD cannot link spoilage.

Report, links, audit entry and keyed response are saved together. The browser
reuses the same submission key for unchanged retries while the page remains open.
Automatic offline EOD queuing and persistence across reloads remain a later phase.

## Optional Telegram alerts

Set both variables before starting the server to forward newly-created
exception alerts to Telegram:

```powershell
$env:TELEGRAM_BOT_TOKEN = "replace-with-bot-token"
$env:TELEGRAM_CHAT_ID = "replace-with-chat-id"
npm start
```

Without these variables, alerts are recorded in PostgreSQL. Approvals are handled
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

## Importing the legacy SQLite database

Install dependencies, create the target PostgreSQL database, set `DATABASE_URL`,
and run the importer once:

```powershell
# Use the same PowerShell window with DATABASE_URL configured above.
node scripts/migrate-sqlite-to-postgres.js
```

Run the importer before starting the app against the target database. The utility
imports `data/tong.db` (or `TONG_DATA_DIR/tong.db`) into an empty PostgreSQL database,
preserving edited inventory, settings, IDs, and recorded data. It verifies row
counts and resets numeric ID sequences. Inserts run in one transaction; any error
rolls them back. A nonempty target is rejected rather than silently skipping rows.
The SQLite source is opened read-only and is retained after import.


Phase 4 adds immutable EOD revisions and review history in PostgreSQL. Existing
reports are captured once as labeled legacy baselines, preserving their payloads
and known reviewer fields without inventing earlier versions. Subsequent
submissions and correction requests/reviews save history atomically. The station
EOD and Manager/Owner inbox display the saved versions and review notes.

Reports dated today in Cebu capture per-item stock quantities and units at
submission time. These are system snapshots, not verified physical closing
counts. Freezer figures remain recorded allocations until Phase 5. Backdated,
future-dated, and legacy reports have no stock snapshot; current stock is never
used as their historical balance. Inventory and payment behavior is unchanged.

`submission.history` and each inbox report's `history` contain `revisions` and
`reviews`. The updated review UI supplies `revisionId` to reject stale reviews.
PostgreSQL rejects updates, deletes, and truncation of saved history. Keep the
additive tables when rolling back application code and freeze EOD writes until a
history-aware version is running again. Old PostgreSQL backups remain restorable
with a safety backup and transactional removal of tables absent from the archive.

The Reports dashboard’s Waste by dish and Waste trend use the same locally bundled SVG chart library and light/orange styling as item price history. Dish waste stays a top-four horizontal bar comparison with the full table available; trend stays a dated line with quantities available through its tooltip and keyboard controls. Both use the selected report range, support tooltips and keyboard inspection, and keep their axes visible for empty periods. Chart rendering reuses the existing report data and does not introduce extra polling.

Reports data tables share local search, typed column sorting, eight-row numbered pagination, consistent currency and quantity alignment, status pills and signed variance indicators. Wide tables scroll inside their card with the item column pinned. Successful 20-second refreshes preserve search, sorting, page and input focus. Native printing includes every matching row across pages; checklist exports continue to use all selected source records.

Desktop screens at least 1024px wide with a fine pointer use a default 125% workspace scale. Viewport-sized dialogs use the corresponding logical dimensions so they remain inside the screen; chart pointer coordinates are normalized to preserve accurate tooltips. Touch layouts and print output retain their responsive default scale.

## Inventory prices

Owner and Manager can edit the current unit price in Manage inventory. Changes require a reason, accept nonnegative amounts with up to two decimal places, and record append-only price history. New raw items receive an initial history entry, including an explicitly entered zero price. Manual edits also update the usual price; existing invoice cost reports keep their current behavior.

Startup installs the PostgreSQL pricing schema automatically, preserves existing history and explicit zero prices, and establishes a dated baseline for existing positive prices.

`npm run prices:check` remains available and continues to inspect usual prices. Existing pricing/EOD helpers and the authoritative development snapshot are preserved.

## Kitchen delivery receiving

Kitchen, Manager and Owner receive deliveries; Accountant retains payment and invoice tasks but cannot record new deliveries. Kitchen EOD previews and submissions include active original delivery receipts for the selected Cebu date, excluding corrections and reversed deliveries. Accountant EOD no longer includes the delivery section. Existing queued Accountant delivery submissions need reconciliation before this permission change is deployed.

Manual leftover controls are removed from the shared service form for all stations. Historical waste records and backend integrations remain supported. Automatic leftover generation is not implemented in this branch; removing the controls does not calculate waste or deduct stock. Existing cooking stock deductions remain unchanged.

## Kitchen and waiter handoffs

Cooked-batch placement records Display once per dish, service and Cebu calendar date. Later placements of that dish, including from another batch, record Refill automatically. The allocation form shows the applicable action. Both actions consume batch standby and contribute to the cumulative Display quantity (total sent to service). Undone placements are excluded; a new service or day starts with Display again. Existing historical entries are preserved.

Kitchen records **Kitchen Out** and waiters record **Received from Kitchen** through the existing refill action. Each entry stores cumulative released and received quantities for the same item, service and Cebu date; discrepancy is released minus received, rounded to three decimal places. The saved confirmation and receipt show those totals. Nonzero differences are audited, and undo stores recalculated totals without changing the original receipt. Retrying a keyed submission does not duplicate the entry.

These are running daily totals, not individually paired transfers or proof of food loss: one station may not have entered its quantity yet. Owner and Manager keep the neutral **Refill** label and their entries are not included as either side. No discrepancy notification or dedicated reconciliation report is added. Startup creates the reconciliation table; older entries are included when that item/date/service is next recalculated, but no historical reconciliation snapshots are backfilled.

## Accountant payments and kitchen supplies

The payment dashboard prioritizes due invoices, supports supplier batches and partial payments, and saves item prices before checkout. Prices outside the 5% range require an Owner review tied to the exact invoice item. Batch checkout submits payments for a separate Manager/Owner approval; Accountant releases approved payments. Pending amounts reserve the invoice balance to prevent duplicate payment.

Receiving a priced delivery with a supplier creates a payable invoice due in 14 days. Deliveries linked to an existing purchase order retain that order and its remaining-quantity checks. Unpriced deliveries can still be recorded without an automatically valued invoice. Existing price history, item-cost reports, replenishment, and activity inbox controls remain available. The original main top bar is retained.


## Workflow connection checks

Run `npm run check:workflows` against the configured database before deployment. This read-only check exits with an error for missing request/order links, empty linked orders or deliveries, duplicate request orders, missing confirmation SMS queue records, missing released-payment receipts, and missing replenishment outbox records. It reports external connection configuration without printing credentials. Repair only identified records; `node scripts/repair-request-orders.js <request-id>` repairs an approved manual request missing its order and records an audit entry.

Once receiving begins, payment checkout and payment history use accepted, non-reversed delivery quantities while retaining original order quantities. Standard payments cannot exceed accepted delivery value. Explicit cash advances retain their separate workflow. Later accepted replacements can reopen a paid purchase with a new balance. Before receiving starts, existing purchase/advance behavior is preserved.

Hermes ordering and online booking collection still require external integration. SMS requires provider configuration. Deployment must use `NODE_ENV=production`; the development station-header access mechanism is not a production login system. Configure authenticated access before exposing staff APIs publicly.

Non-food supply orders (such as plastic bags and Zonrox) automatically use Puregold for manual requests, direct purchases and automatic replenishment. Food and non-food must be submitted in separate orders so their supplier assignments stay correct. Existing paid or received supplier history is preserved.
