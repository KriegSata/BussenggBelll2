# Development dataset rules

- For table-booking payments/SMS, read `docs/BOOKING-PAYMENTS.md`. New bookings for 4+ guests hold seats for 30 minutes and require a 50% deposit (weekday ₱549 / weekend ₱599 per guest); submitted payments require Accounting confirmation. Online collection is unconnected and SMS adapters need provider credentials.

- The authoritative PostgreSQL development dataset is `snapshots/latest.sql` on `main`.
- Only the designated source PC operated by @KriegSata may regenerate this tracked file. Do not switch another machine to source mode without explicit authorization.
- Other machines may export only `.local-snapshot/latest.sql`, which must remain ignored by Git. Never commit local configuration, local snapshots, database credentials, or receipt/proof uploads.
- Do not merge two SQL dumps or resolve snapshot conflicts by combining them. Preserve the authoritative `main` snapshot; ask the owner to publish a new one when needed.
- `npm start` and `npm run dev` replace a dedicated local database when the shared snapshot hash changes. The replacement happens before the server accepts input. Unchanged snapshots preserve local edits.
- Snapshot markers are local and database-specific. Do not commit markers or delete them to force an unsolicited restore.
- Code review for authoritative snapshot changes belongs to @KriegSata. Do not disable or bypass GitHub protection to publish someone else's dataset.
- Read README's shared development snapshot section before changing capture, startup, or restore behavior.
- These snapshots are development-only. Production/VPS must use `NODE_ENV=production`, which disables capture and restoration.
- A test database is never an acceptable substitute for the source user's real development dataset. Use temporary databases for tests and never publish their exports as `snapshots/latest.sql`.
