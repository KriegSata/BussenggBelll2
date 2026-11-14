-- migrations/price-history.sql
-- Item prices: a current price on stock_items, plus an append-only history table.
-- Safe to re-run: every statement is IF NOT EXISTS or guarded, so nothing is lost.
--
-- Run it in pgAdmin: paste the whole file in the Query Tool and press F5 ONCE.
-- Nothing is saved unless COMMIT runs.

BEGIN;

-- 1) The price an item costs right now, and when it last changed.
ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS current_price DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS price_updated_at TIMESTAMPTZ;

-- 2) Every price an item has carried, newest last.
CREATE TABLE IF NOT EXISTS item_price_history (
  id SERIAL PRIMARY KEY,
  stock_item_id INTEGER NOT NULL REFERENCES stock_items(id),
  price DOUBLE PRECISION NOT NULL CHECK (price >= 0),
  effective_date DATE NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('PURCHASE','MANUAL')),
  delivery_id INTEGER REFERENCES deliveries(id),
  changed_by TEXT NOT NULL REFERENCES users(id),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS item_price_history_item_effective
  ON item_price_history (stock_item_id, effective_date DESC, id DESC);

-- 3) Append-only enforcement.
CREATE OR REPLACE FUNCTION reject_price_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN RAISE EXCEPTION 'Price history is append-only'; END $$;
CREATE OR REPLACE TRIGGER append_only_price_history BEFORE UPDATE OR DELETE OR TRUNCATE ON item_price_history
  FOR EACH STATEMENT EXECUTE FUNCTION reject_price_history_change();

-- 4) Seed current_price from the price the app already keeps.
UPDATE stock_items SET current_price = usual_price
WHERE current_price = 0 AND usual_price > 0 AND price_updated_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM item_price_history h WHERE h.stock_item_id = stock_items.id);

-- 5) Report: eyeball this before COMMIT.
SELECT count(*) AS items,
       count(*) FILTER (WHERE current_price > 0) AS priced,
       count(*) FILTER (WHERE current_price = 0) AS still_unpriced,
       count(*) FILTER (WHERE price_updated_at IS NOT NULL) AS with_timestamp
FROM stock_items;

COMMIT;