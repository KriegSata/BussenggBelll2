# Files added in the pricing session

Everything listed here was added on 2026-11-05 to get the app running on the
`update-spoiled-food` branch and to load ingredient prices. **None of it is committed.**
`git status` shows all of it as untracked, and **no file under `src/` or `public/` was
modified**, so the app's behaviour is exactly as the branch had it.

Each script uses the project's own `pg` driver, so `psql` and other client tools are not
required. Every one of them needs `DATABASE_URL` in the same PowerShell window, and
`PGSSL = "disable"` for a local server without TLS.

## The files

| File | What it does | Touches the database |
| --- | --- | --- |
| `ingredients-prices.sql` | The price load. Creates missing raw ingredients, then sets `usual_price` on every matching raw item. Skips prepared dishes. Ends in `COMMIT`, with a commented `ROLLBACK` for a dry run. Safe to re-run. | Writes |
| `run-prices.js` | Runs that SQL file through the project's driver and prints every result set. Use it when `psql` is not installed. | Writes, because the SQL does |
| `check-prices.js` | Prints counts, the unpriced raw items, the 15 newest items, and names that look like duplicates. With `--csv` it also writes `price-list.csv`. | Read only |
| `db-create.js` | Creates the `tongsbuffet` database if it does not exist. Point `DATABASE_URL` at the maintenance database, usually `/postgres`, before running it. | Creates a database |
| `qa-eod.js` | Test harness for the EOD and spoiled food flow. Creates its own throwaway database and drops it afterwards, so it never touches real data. | Writes to a temporary database only |
| `PRICES.md` | Documentation of the prices: how a price is stored and used, the 44 priced items with unit and price, the averaged values, the open questions, and what is still unpriced. | No |
| `price-list.csv` | Not created yet. Appears when `check-prices.js --csv` runs. Every raw item with unit and price, meant to be filled in for the remaining ingredients. | No |

## How to run them

```powershell
cd F:\Projects\BussenggBelll2
$env:PGSSL = "disable"
$env:DATABASE_URL = "postgresql://postgres:PASSWORD@localhost:5432/tongsbuffet"

node prices/check-prices.js --csv    # see the current state, write the worksheet
node prices/run-prices.js            # apply ingredients-prices.sql
node prices/qa-eod.js                # exercise the EOD flow
```

`db-create.js` is the one exception, since it points at the maintenance database first:

```powershell
$env:DATABASE_URL = "postgresql://postgres:PASSWORD@localhost:5432/postgres"
node prices/db-create.js
```

## What to keep

- **Keep** `PRICES.md` and `ingredients-prices.sql`. Together they are the record of what
  was priced and the place to add the remaining rows.
- **Keep** `check-prices.js` if periodic checks are useful. It is read only.
- **Delete when done** with them: `run-prices.js`, `db-create.js`, `price-list.csv`.
  All three can be regenerated or re-created in a minute.
- **`qa-eod.js` has never been run.** It was written but not executed, because command
  execution was unavailable at the time. Treat its first run as a test of the harness
  itself, not as a test result.

## Caveats worth remembering

- Running SQL directly writes no `audit_log` and no `inventory_ledger` rows, unlike
  editing in the app. There is no record of who changed a price or when.
- The updated price is the standing price. Request stock keeps prefilling the newest
  pasted price from a past request or purchase, per `src/inventory-management.js:6-12`.
  The food cost report and the CSV export are where the change shows.
- Prepared dishes hold no price by design, at `src/inventory-management.js:31`.
