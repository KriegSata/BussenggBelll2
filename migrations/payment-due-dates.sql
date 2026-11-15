-- migrations/payment-due-dates.sql
-- Supplier bills: an amount due and a due date on the purchase request a payment is made against.
-- Safe to re-run: both statements are ADD COLUMN IF NOT EXISTS and the backfill is guarded.
-- Nothing is dropped, renamed, or changed on the payments table - no payments column is touched.
--
-- Run it in pgAdmin by pasting the whole file and pressing F5 ONCE, or without psql via:
--     $env:DATABASE_URL = "postgresql://postgres:newpass123@localhost:5432/tongsbuffet"
--     node migrations/run-price-history.js   (swap the file name for this one, or use psql below)
--     psql $env:DATABASE_URL -f migrations/payment-due-dates.sql
--
-- The app also adds these columns at startup, so this file is for running the change by hand.

BEGIN;

-- 1) What is owed on an approved purchase, and when it falls due.
ALTER TABLE purchase_requests ADD COLUMN IF NOT EXISTS amount_due DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE purchase_requests ADD COLUMN IF NOT EXISTS due_date DATE;

-- 2) Fill the amount due on bills that predate this column. The default is the app's existing
--    payable ceiling, the purchase estimate plus the 5% allowance (src/server.js
--    PAYMENT_ALLOWANCE_RATE), so no purchase suddenly becomes unpayable. A Manager or Owner can
--    replace this with the real invoice amount afterwards.
UPDATE purchase_requests SET amount_due = ROUND((total_estimate * 1.05)::numeric, 2)
WHERE amount_due = 0 AND total_estimate > 0;

-- 3) Report: eyeball this before COMMIT.
SELECT count(*) AS approved_purchases,
       count(*) FILTER (WHERE amount_due > 0) AS with_amount_due,
       count(*) FILTER (WHERE due_date IS NOT NULL) AS with_due_date,
       count(*) FILTER (WHERE due_date IS NOT NULL AND due_date < (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date) AS already_overdue
FROM purchase_requests WHERE status = 'APPROVED';

-- 4) Paid so far and the derived status. Nothing here is stored; it is recomputed on read.
SELECT pr.id, pr.reference, pr.amount_due, pr.due_date,
       COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.purchase_request_id = pr.id), 0) AS amount_paid,
       CASE
         WHEN COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.purchase_request_id = pr.id), 0) <= 0 THEN 'UNPAID'
         WHEN COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.purchase_request_id = pr.id), 0) + 0.005 < pr.amount_due THEN 'PARTIALLY_PAID'
         ELSE 'PAID'
       END AS payment_status
FROM purchase_requests pr WHERE pr.status = 'APPROVED' ORDER BY pr.due_date NULLS LAST, pr.id;

COMMIT;
-- ROLLBACK;
