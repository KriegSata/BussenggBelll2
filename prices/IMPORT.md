Import the 44 ingredient/supply prices in `ingredients-prices.sql` from Max-Main-Branch-3 using the source PC's real development database:

```powershell
node prices/import-prices.js
npm run snapshot:capture
```

Set `DATABASE_URL` before running. The importer creates missing raw items with zero stock, updates usual/current prices, and records dated price history and audit entries. Existing stock quantities and units are preserved. Duplicate normalized names, dish-name matches or differing units abort the whole transaction. Repeating an unchanged import adds no history.

The source SQL is already present on main; this runner connects it to current-price/history storage. Do not manually combine or edit database dumps. Capture the real source database using the existing snapshot workflow after the import; never publish a disposable test database as the shared snapshot.
