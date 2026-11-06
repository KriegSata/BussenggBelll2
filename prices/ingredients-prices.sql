-- ingredients-prices.sql
-- Adds any raw ingredient that is not in stock_items yet, then sets its price.
-- Safe to re-run: it never touches quantities, units of existing items, or names.
--
-- 1. Back up first (needs pg_dump on PATH):  npm run backup
-- 2. Run it (needs psql, pgAdmin, or the node runner below):
--      psql $env:DATABASE_URL -f ingredients-prices.sql
--    In pgAdmin, paste the whole file and press F5 ONCE, because the temp table
--    only lives inside one execution.
-- 3. Nothing is saved unless COMMIT runs. Read the report first, then COMMIT.
--    Wrong values? Edit them above and run the file again, or ROLLBACK.

BEGIN;

-- name       = what you want to see in the app
-- bucket     = 'raw food' for food, 'grocery (food & non-food)' for supplies
-- unit       = what you will count in (quantities are entered in this unit)
-- price      = price for one of that unit
CREATE TEMP TABLE ingredient_prices (name text, bucket text, unit text, price numeric);

INSERT INTO ingredient_prices (name, bucket, unit, price) VALUES
  ('Chicken skin',        'raw food', 'kg',    125.00),
  ('CLQ',                 'raw food', 'kg',    145.00),
  ('Pork adobo cut',      'raw food', 'kg',    230.00),
  ('Bangus belly',        'raw food', 'kg',    230.00),
  ('Crabs',               'raw food', 'kg',    285.00),
  ('Crabs (Medium)',      'raw food', 'kg',    280.00),
  ('Guso',                'raw food', 'kg',     55.00),
  ('Litob',               'raw food', 'kg',    250.00),
  ('Scallop whole',       'raw food', 'kg',     80.00),
  ('Shrimp',              'raw food', 'kg',    350.00),
  ('Tahong (mussels)',    'raw food', 'kg',    120.00),
  ('Talaba',              'raw food', 'kg',     52.50),
  ('Tuna panga (Medium)', 'raw food', 'kg',    190.00),
  ('Tuna panga (Small)',  'raw food', 'kg',    165.00),
  ('Butter',              'raw food', 'pack',   49.50),  -- 200g pack
  ('Cheese',              'raw food', 'pack',  148.00),  -- 430g pack
  ('Gulaman (Green)',     'raw food', 'pc',     18.00),
  ('Gulaman (White)',     'raw food', 'pc',     18.00),
  ('Tanghon',             'raw food', 'pack',   94.50),  -- 907g pack
  ('Brown sugar',         'raw food', 'kg',     86.90),
  ('White sugar',         'raw food', 'pack',   40.20),  -- half kilo; see note below
  ('Condensed milk',      'raw food', 'can',    41.30),
  ('Evaporated milk',     'raw food', 'can',    31.00),
  ('Nestle iced tea',     'raw food', 'pc',     19.30),
  ('Whole kernel corn',   'raw food', 'can',    41.20),  -- 425g can
  ('Ketchup',             'raw food', 'kg',     72.50),
  ('Oyster sauce',        'raw food', 'bottle',385.00),  -- half gallon
  ('Soy sauce',           'raw food', 'gal',   205.00),
  ('Vinegar',             'raw food', 'gal',   167.00),
  ('Chicken cubes',       'raw food', 'box',    72.30),
  ('Ginisang mix',        'raw food', 'box',    67.20),  -- 16 pcs
  ('Magic sarap',         'raw food', 'box',    77.80),  -- 16 pcs
  ('Salt',                'raw food', 'kg',     21.50),
  ('Vitsin',              'raw food', 'kg',    236.00),
  ('Sesame oil',          'raw food', 'bottle',330.00),  -- 410 mL
  ('Alcohol',             'grocery (food & non-food)', 'gal',  435.00),
  ('Dish liquid',         'grocery (food & non-food)', 'bottle', 99.50),  -- 1940 mL
  ('Downy',               'grocery (food & non-food)', 'pack',  69.50),  -- one dozen
  ('Garbage bag',         'grocery (food & non-food)', 'roll', 124.00),
  ('Gasul',               'grocery (food & non-food)', 'kg',    50.00),
  ('Plastic bag (L)',     'grocery (food & non-food)', 'pack', 246.00),  -- 100 pcs
  ('Plastic gloves',      'grocery (food & non-food)', 'pack',  71.10),
  ('Powder',              'grocery (food & non-food)', 'pack',  40.40),  -- 6 pcs
  ('Uling',               'grocery (food & non-food)', 'sack', 450.00);

-- 0) READ THIS FIRST: names in your list that do not exist yet. The next statement
--    CREATES these as brand new items. Read the list before you commit: a misspelled
--    name does not get reported as an error, it silently becomes a duplicate item
--    alongside the real one.
SELECT p.name AS will_be_created, p.bucket, p.unit, p.price
FROM ingredient_prices p
WHERE NOT EXISTS (
  SELECT 1 FROM stock_items s
  WHERE lower(btrim(regexp_replace(s.name, '\s+', ' ', 'g'))) = lower(btrim(regexp_replace(p.name, '\s+', ' ', 'g')))
)
ORDER BY p.name;

-- 1) Create ingredients that do not exist yet, with zero stock.
INSERT INTO stock_items (name, category, unit, item_type, on_hand, reserved, freezer, reorder_point, usual_price)
SELECT btrim(regexp_replace(p.name, '\s+', ' ', 'g')), p.bucket, p.unit, 'RAW', 0, 0, 0, 0, p.price
FROM ingredient_prices p
WHERE NOT EXISTS (
  SELECT 1 FROM stock_items s
  WHERE lower(btrim(regexp_replace(s.name, '\s+', ' ', 'g'))) = lower(btrim(regexp_replace(p.name, '\s+', ' ', 'g')))
);

-- 2) Set the price on every raw item that matches, existing or just created.
--    Prepared dishes are skipped: the app keeps dish prices at zero on purpose.
UPDATE stock_items s
SET usual_price = p.price
FROM ingredient_prices p
WHERE s.item_type = 'RAW'
  AND lower(btrim(regexp_replace(s.name, '\s+', ' ', 'g'))) = lower(btrim(regexp_replace(p.name, '\s+', ' ', 'g')));

-- 3) Anything in your list that still has no matching item. After step 1 this should
--    always be empty; rows here mean the insert was refused, not that a name is wrong.
SELECT p.name AS unmatched
FROM ingredient_prices p
LEFT JOIN stock_items s
  ON lower(btrim(regexp_replace(s.name, '\s+', ' ', 'g'))) = lower(btrim(regexp_replace(p.name, '\s+', ' ', 'g')))
WHERE s.id IS NULL
ORDER BY p.name;

-- 4) What to eyeball before committing: prices, and how many raw items are priced
SELECT s.name, s.category, s.unit, s.usual_price
FROM stock_items s
WHERE s.item_type = 'RAW' AND s.usual_price > 0
ORDER BY s.category, s.name;

SELECT count(*) AS raw_items,
       count(*) FILTER (WHERE usual_price > 0) AS priced_items,
       count(*) FILTER (WHERE usual_price = 0) AS still_unpriced
FROM stock_items WHERE item_type = 'RAW';

-- Happy with the report? COMMIT. Anything off? ROLLBACK and fix the numbers above.
COMMIT;
-- ROLLBACK;
