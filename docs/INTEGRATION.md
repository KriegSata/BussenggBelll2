**PostgreSQL integration — November 2, 2026**

Base: `update-spoiled-food` at `b81b027`. Implementation branch: `integration/postgresql-eod`.

The user approved planning additive PostgreSQL changes, preserving existing reports, and batch-linked freezer movements with a reviewed opening balance. Implementation of each major phase requires separate approval. Phase 3 was subsequently approved and has been implemented locally with its additive PostgreSQL table. Stock-accounting behavior is unchanged.

**Implemented: Phase 1 — EOD correctness**

- EOD loads are invalidated when date, service, station, page, or the latest request changes. Stale successes and failures cannot overwrite a newer preview.
- Submitting requires a current preview and uses its station/date/service. Date, service, generation, and station controls are locked during submission and refresh, and unlocked on failure.
- Quantity totals exclude reversed originals and their linked undo/correction receipts while preserving those rows in history.
- Newly submitted activity snapshots include reversal status and the linked original receipt ID. Existing submissions remain unchanged.
- Attendance requires a valid 24-hour HH:MM time; overnight shifts remain allowed. Invalid and year-zero report dates are rejected.
- The PWA shell cache advances to v41 so updated clients receive the changed script.

Files: `public/app.js`, `public/sw.js`, `src/server.js`, `tests/eod-ui.test.js`, `tests/server.test.js`.

**Verified: Phase 2 — inherited branch compatibility**

`TemporaryEOD-nofoodmax` and `EODversion1` are already ancestors of the base. Their inventory controls, requests, batch allocations, and payment filtering remain in the implementation branch; merging those ancestors again adds no functionality.

The owner-reporting branch remains a separate SQLite implementation. Existing PostgreSQL report tests cover waste, turnover, suppliers, costs, fulfillment, forecasts, exports, and backup controls. There is no demonstrated missing feature that warrants replacing these implementations with older code. The current forecast tests also verify exclusion of freezer transfers and inclusion of zero-activity days, and exports handle multiline values and spreadsheet formulas.

The initial full suite found three pre-existing failures: both menu tests and the SQLite-import test attempted to execute the EOD schema's PostgreSQL JSONB cast in SQLite fixtures. The fixture conversion now removes that cast. Application storage remains PostgreSQL.

Validation: all 126 tests passed on Node 24.15.0 using a disposable PostgreSQL 18 cluster bound to localhost on a separate port. Each integration test file creates and removes its own database. The full suite includes migration and backup/restore checks. These checks use synthetic data, not the restaurant's database. Browser rendering has not been manually tested.

**Implemented after approval: Phase 3 — structured spoilage linked to existing waste logs**

Waiter and Kitchen EOD forms allow selecting their recorded, non-reversed `LEFTOVER / DISCARD` service logs for the report date and service. Each selected row shows its dish, kilograms, reason, and source reference. For an `ALL` report, eligible events can come from any service on that date. Manual legacy spoilage descriptions remain visible and editable under the existing correction workflow.

Use the existing Log service form to record a new waste event, then select that event in EOD. This avoids creating a second independent waste total. Historical reports can link already recorded events; their text will not be parsed into quantities or retroactively written into inventory.

Additive PostgreSQL table: `eod_spoilage_entries`, created idempotently at startup.

| Field / constraint | Purpose |
|---|---|
| `id` primary key | Stable row identity |
| `eod_report_id` foreign key to eod_reports | Owning report |
| `service_log_id` foreign key to service_logs | Canonical operational waste event |
| `stock_item_id` foreign key to stock_items | Recorded item identity |
| `kilos`, positive finite number | Quantity copied from the validated waste event |
| `reason`, nonblank text | Reason copied from the validated waste event |
| `created_by` foreign key to users; `created_at` timestamp | Submission provenance |
| unique (`eod_report_id`, `service_log_id`) | Prevent repeated selection within a report |

The same underlying event may be referenced by a service-specific report and an ALL report. Management waste totals continue to come from service_logs, excluding reversals; reports must never sum the link table as additional waste. Linked quantities are not independent stock deductions.

Server rules: verify the event belongs to the submitting station, matches the report date/service, is a discard, and is not reversed. Derive dish/quantity/reason on the server rather than trusting client copies. Store report and links in one transaction with idempotent retry handling. A stale or reversed selection must fail without partially saving the EOD. On correction, update the current report's selection transactionally; immutable previous-revision storage is a separate Phase 4 change.

Affected files: `src/db.js` (additive DDL), `src/eod-spoilage.js` (shared eligible/saved log queries), `src/server.js` (transactional EOD links and review data), `scripts/backup.js`, `public/app.js`, `public/index.html`, `public/styles.css`, `public/sw.js`, EOD/API/backup tests, and README. Existing reports require no data backfill and remain readable without linked rows.

Acceptance checks: reject another station's event, incorrect date/service, reversed event, duplicate IDs, and client-altered quantities; preserve legacy text; verify rollback and retry behavior; show a selected waste event once in management totals even when linked by multiple reports; back up and restore both links and source records.

Rollback: stop writes, retain the additive table and new records, and revert application code to the Phase 1/2 version. That version continues reading existing EOD payloads and ignores the new table. Do not drop the table or restore an old backup over later operational work as a routine rollback. A backup made before migration is a disaster-recovery checkpoint, not a way to discard newer entries.

Phase 3 also handles restoring a pre-Phase-3 PostgreSQL archive: the new table is removed in the same transaction as the restore, then startup recreates it empty. The old archive's reports remain intact; newer data is retained in the pre-restore safety backup. A deliberately blocked restore test verifies that live data and links survive a failed restore. This compatibility path requires `psql` as well as `pg_dump`/`pg_restore`.

Retry keys are kept in the current browser page; EOD offline queue/reload persistence is still Phase 7. Submitted linked spoilage is included in printable results. Historical reversal flags are shown on saved links and unavailable entries are excluded when correcting the report.

Stock balances are unaffected by Phase 3; changing them belongs to Phase 5.

Phase 3 validation: all 134 tests pass against disposable PostgreSQL 18 databases; `npm run build` and `git diff --check` pass. Coverage includes scoped selections, malformed IDs, canonical quantities, duplicates and retries, corrections and old-client omissions, rollback after an injected link failure, upgrade from a schema without the new table, printed output, restore of new and older archives, and preservation of live data after a failed restore. No production database was modified. Browser rendering has not been manually inspected.

**Implemented after approval: Phase 4 — immutable EOD history and timestamped snapshots**

Added `eod_report_revisions` (report ID, revision number, legacy-baseline flag, submitted payload, spoilage snapshot, optional stock snapshot, actor and capture timestamp) and `eod_review_events` (report ID, revision ID, action, reviewer, note and timestamp). Unique report/revision numbers prevent duplicate history. Existing eod_reports remains the current view so existing routes and clients continue working.

Capture the existing saved version once as an explicitly labeled legacy baseline, without inventing earlier revisions or closing balances. Each subsequent submission/correction appends a revision in the same transaction as the report and spoilage links; each review appends its action and note. Provide a read-only history view for the submitter and Manager/Owner. Later corrections or operational reversals must not rewrite older snapshots.

For reports dated today in Manila, capture per-item quantities and units at submission time and label them with that timestamp, not as an independently verified physical closing count. Historical and future-dated reports show historical balances unavailable; do not substitute current stock. Existing freezer figures remain labeled recorded allocations until Phase 5 establishes actual movement balances. Capture the fields as they exist without changing inventory or payment behavior.

Affected code: src/db.js, EOD submit/review/read routes and shared queries, EOD/history UI, backup compatibility for archives lacking the new history tables, README and PostgreSQL/UI tests. Tests must cover baseline preservation, immutable corrections/reviews, duplicate retry prevention, snapshot timestamps, unavailable historical balances, rollback after failures, and old/new backup restore.

Rollback: retain the additive history tables and their contents and revert application code. Freeze reporting writes during rollback to avoid gaps in the history; an older app cannot append the new revision records. Restoring an old backup is a separate recovery operation that replaces newer data, not the routine rollback path. Phase 4 is implemented locally; no production migration or deployment has been performed.

Phase 4 implementation details: PostgreSQL triggers reject updates, deletes and truncation of revisions and review events. Startup captures each existing report once under the application's write lock, including its saved reviewer fields; it invents no earlier review events. New revisions capture server-derived activity and spoilage alongside report fields. Review events reference the specific revision. The updated UI sends that revision ID and rejects stale review attempts; older clients may omit it and retain the previous review behavior.

The station EOD and Manager/Owner inbox show expanded, read-only history, including timestamped per-item units and separate cooked-batch freezer allocations in kilograms. These saved details are included in printable EOD results. Live kitchen balance aggregates are now null in the API and no longer shown as historical totals. EOD preview activity remains a live view of operational records; saved history preserves the submitted view.

Backups include both history tables. Restoring an archive without those tables removes dependent history tables inside the same restore transaction, then startup captures the restored reports as legacy baselines. The pre-restore safety backup retains the newer history. Failed restores preserve live history.

Phase 4 validation: all 140 tests pass on disposable PostgreSQL 18 databases, including immutable history, corrections, scoped access, stale review rejection, idempotent retries, legacy baseline preservation, unavailable historical/future balances, reversal snapshot preservation, failure rollback, UI escaping, and old/new backup restore. `npm run build` and `git diff --check` pass. Browser appearance and a production migration have not been manually tested.

**Later phases — each requires its own implementation approval**

| Phase | Scope | Major decisions and acceptance criteria |
|---|---|---|
| 5: Batch-linked freezer movements | Freezing, withdrawal, refreezing, disposal, reversal, and reconciled opening balances | Review opening balances per batch and record who approved the cutover. Do not automatically replay historical service events. Prevent negative remaining quantities and reconcile dashboard, dish status, and EOD views. |
| 6: Payment reconciliation | Recorded versus declared amounts, computed variance, references and pending items | Agree whether the system amount means entered, approved, or released payments and which timestamp defines the reporting day. EOD review must not authorize or release payments. |
| 7: Offline and recovery | Durable EOD drafts and queue, conflict resolution, duplicate prevention, full restore checks | Resolve report/correction version conflicts explicitly. Keep accepted idempotency keys in backups. Distinguish database recovery from device-local drafts and queued entries. |

Known remaining limitations: freezer service events still do not change stock balances; station selection remains the existing unauthenticated kiosk model. Those behaviors were not silently changed in Phase 1/2. A manual browser check and deployment approval remain outstanding.
