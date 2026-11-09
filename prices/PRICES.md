# Ingredient prices

What each raw ingredient costs, and how the app uses that number.

Source: `ingredients-prices.sql`, applied to the `tongsbuffet` PostgreSQL database on
2026-11-05. Regenerate the live sheet any time with `node prices/check-prices.js --csv`,
which writes `price-list.csv`.

## How a price is stored and used

- The price lives on the item itself, in `stock_items.usual_price`, and it is stored
  **per the item's unit**. An item counted in `gal` holds the price of one gallon.
- The app's "latest price" is not this number. It is the newest price from a stock
  request or a purchase request, and `usual_price` is only the fallback, per
  `src/inventory-management.js:6-12`. So Request stock keeps prefilling the last
  pasted price for any item that has history.
- Estimated food cost uses `usual_price` directly, multiplying it by the raw kilos
  recorded on a batch, at `src/server.js:1143`.
- Prepared dishes carry no price. The app forces a dish price to zero at
  `src/inventory-management.js:31`, and food cost is derived from the raw materials
  instead.
- Editing a price in the app writes an audit row. Editing it by SQL does not.

## Priced ingredients

44 items, in the bucket order they appear in the app.

| Item | Bucket | Unit | Price |
| --- | --- | --- | --- |
| Bangus belly | Raw food | kg | 230.00 |
| Brown sugar | Raw food | kg | 86.90 |
| Butter | Raw food | pack | 49.50 |
| Cheese | Raw food | pack | 148.00 |
| Chicken cubes | Raw food | box | 72.30 |
| Chicken skin | Raw food | kg | 125.00 |
| CLQ | Raw food | kg | 145.00 |
| Condensed milk | Raw food | can | 41.30 |
| Crabs | Raw food | kg | 285.00 |
| Crabs (Medium) | Raw food | kg | 280.00 |
| Evaporated milk | Raw food | can | 31.00 |
| Ginisang mix | Raw food | box | 67.20 |
| Gulaman (Green) | Raw food | pc | 18.00 |
| Gulaman (White) | Raw food | pc | 18.00 |
| Guso | Raw food | kg | 55.00 |
| Ketchup | Raw food | kg | 72.50 |
| Litob | Raw food | kg | 250.00 |
| Magic sarap | Raw food | box | 77.80 |
| Nestle iced tea | Raw food | pc | 19.30 |
| Oyster sauce | Raw food | bottle | 385.00 |
| Pork adobo cut | Raw food | kg | 230.00 |
| Salt | Raw food | kg | 21.50 |
| Scallop whole | Raw food | kg | 80.00 |
| Sesame oil | Raw food | bottle | 330.00 |
| Shrimp | Raw food | kg | 350.00 |
| Soy sauce | Raw food | gal | 205.00 |
| Tahong (mussels) | Raw food | kg | 120.00 |
| Talaba | Raw food | kg | 52.50 |
| Tanghon | Raw food | pack | 94.50 |
| Tuna panga (Medium) | Raw food | kg | 190.00 |
| Tuna panga (Small) | Raw food | kg | 165.00 |
| Vinegar | Raw food | gal | 167.00 |
| Vitsin | Raw food | kg | 236.00 |
| White sugar | Raw food | pack | 40.20 |
| Whole kernel corn | Raw food | can | 41.20 |
| Alcohol | Grocery (food & non-food) | gal | 435.00 |
| Dish liquid | Grocery (food & non-food) | bottle | 99.50 |
| Downy | Grocery (food & non-food) | pack | 69.50 |
| Garbage bag | Grocery (food & non-food) | roll | 124.00 |
| Gasul | Grocery (food & non-food) | kg | 50.00 |
| Plastic bag (L) | Grocery (food & non-food) | pack | 246.00 |
| Plastic gloves | Grocery (food & non-food) | pack | 71.10 |
| Powder | Grocery (food & non-food) | pack | 40.40 |
| Uling | Grocery (food & non-food) | sack | 450.00 |

Prices that were averaged from two different quotes in the source file: Chicken skin
130 and 120 became 125, CLQ 150 and 140 became 145, Crabs 280 and 290 became 285,
Guso 50 and 60 became 55, Tahong 130 and 110 became 120, Talaba 45 and 60 became 52.50,
and Tuna panga (Small) 170 and 160 became 165.

## Open questions on these 44

- **White sugar** is stored as `pack` at 40.20, which follows the "half kilo" note in
  the source. If you would rather count it in kilos, the unit becomes `kg` and the
  price becomes 80.40.
- **Powder** is ambiguous. It could be laundry or milk powder. Rename it if the app
  should show something more specific, but rename it in the inventory list rather than
  creating a second item.
- **Gasul** is priced per kilo, which is the usual way LPG is sold, and it sits in the
  Grocery bucket with the other non-food supplies.
- **Units are a first pass.** Each one decides how quantities get typed in later, so
  they are worth a slow read once.

## Not priced yet

The source spreadsheet had roughly 89 further rows with no price. Those were skipped,
so those ingredients are either missing entirely or sitting at a price of zero.

To finish them:

```powershell
node prices/check-prices.js --csv
```

`price-list.csv` then lists every raw item with its unit and price. Fill in the zeros,
and either paste those rows into the `VALUES` list in `ingredients-prices.sql` and
re-run it, or edit a handful at a time in Manage inventory, which keeps an audit trail.

The 20 prepared dishes are not part of this list. They are installed by the app from
`src/food-menu.js:1-6` and deliberately carry no price.
