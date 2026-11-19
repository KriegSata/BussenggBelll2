## Completed ingredient workbook

Run `node prices/import-workbook-prices.js` from the app directory to import the 80 complete entries from `Ingredients_Prices (1).xlsx`, sheet `No Price`. The checked-in `workbook-prices.json` records those prices and the five incomplete rows that are skipped. The reference sheet is not reimported. Workbook `kl` units map to `kg`; other units retain their package size so prices remain per listed package. Lemon's explicit zero price is retained. Pork kasim / liempo is skipped until its missing unit is supplied.

Use the same backup and source snapshot workflow below. Existing quantities and units are preserved; a unit conflict aborts the entire transaction. New items start with zero stock. Each change records the workbook source in price history and the audit log, and repeating an unchanged import creates no additional history.

## Original supplier import

Import the 44 ingredient/supply prices in `ingredients-prices.sql` from Max-Main-Branch-3 using the source PC's real development database:

```powershell
node prices/import-prices.js
npm run snapshot:capture
```

Set `DATABASE_URL` before running. The importer creates missing raw items with zero stock, updates usual/current prices, and records dated price history and audit entries. Existing stock quantities and units are preserved. Duplicate normalized names, dish-name matches or differing units abort the whole transaction. Repeating an unchanged import adds no history.

The source SQL is already present on main; this runner connects it to current-price/history storage. Do not manually combine or edit database dumps. Capture the real source database using the existing snapshot workflow after the import; never publish a disposable test database as the shared snapshot.
