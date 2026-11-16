--
-- PostgreSQL database dump
--

\restrict tCfDpS3RIUr50Oa076Ibffv7JUb4vXR7XW0tzJfVOVECDhZTLbrDQBC82A4mzl0

-- Dumped from database version 18.1
-- Dumped by pg_dump version 18.1

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

ALTER TABLE IF EXISTS ONLY public.takeout_movements DROP CONSTRAINT IF EXISTS takeout_movements_takeout_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.takeout_movements DROP CONSTRAINT IF EXISTS takeout_movements_raw_stock_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.takeout_movements DROP CONSTRAINT IF EXISTS takeout_movements_actor_id_fkey;
ALTER TABLE IF EXISTS ONLY public.table_bookings DROP CONSTRAINT IF EXISTS table_bookings_table_id_fkey;
ALTER TABLE IF EXISTS ONLY public.table_bookings DROP CONSTRAINT IF EXISTS table_bookings_payment_reviewed_by_fkey;
ALTER TABLE IF EXISTS ONLY public.table_bookings DROP CONSTRAINT IF EXISTS table_bookings_bundle_id_fkey;
ALTER TABLE IF EXISTS ONLY public.service_logs DROP CONSTRAINT IF EXISTS service_logs_stock_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.service_logs DROP CONSTRAINT IF EXISTS service_logs_batch_id_fkey;
ALTER TABLE IF EXISTS ONLY public.service_logs DROP CONSTRAINT IF EXISTS service_logs_actor_id_fkey;
ALTER TABLE IF EXISTS ONLY public.reversible_entries DROP CONSTRAINT IF EXISTS reversible_entries_receipt_id_fkey;
ALTER TABLE IF EXISTS ONLY public.reversals DROP CONSTRAINT IF EXISTS reversals_receipt_id_fkey;
ALTER TABLE IF EXISTS ONLY public.requests DROP CONSTRAINT IF EXISTS requests_requested_by_fkey;
ALTER TABLE IF EXISTS ONLY public.requests DROP CONSTRAINT IF EXISTS requests_replenishment_stock_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.requests DROP CONSTRAINT IF EXISTS requests_received_by_fkey;
ALTER TABLE IF EXISTS ONLY public.requests DROP CONSTRAINT IF EXISTS requests_approved_by_fkey;
ALTER TABLE IF EXISTS ONLY public.request_items DROP CONSTRAINT IF EXISTS request_items_stock_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.request_items DROP CONSTRAINT IF EXISTS request_items_request_id_fkey;
ALTER TABLE IF EXISTS ONLY public.purchase_requests DROP CONSTRAINT IF EXISTS purchase_requests_supplier_id_fkey;
ALTER TABLE IF EXISTS ONLY public.purchase_requests DROP CONSTRAINT IF EXISTS purchase_requests_request_id_fkey;
ALTER TABLE IF EXISTS ONLY public.purchase_requests DROP CONSTRAINT IF EXISTS purchase_requests_prepared_by_fkey;
ALTER TABLE IF EXISTS ONLY public.purchase_requests DROP CONSTRAINT IF EXISTS purchase_requests_approved_by_fkey;
ALTER TABLE IF EXISTS ONLY public.purchase_items DROP CONSTRAINT IF EXISTS purchase_items_stock_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.purchase_items DROP CONSTRAINT IF EXISTS purchase_items_purchase_request_id_fkey;
ALTER TABLE IF EXISTS ONLY public.purchase_invoices DROP CONSTRAINT IF EXISTS purchase_invoices_recorded_by_fkey;
ALTER TABLE IF EXISTS ONLY public.purchase_invoices DROP CONSTRAINT IF EXISTS purchase_invoices_purchase_request_id_fkey;
ALTER TABLE IF EXISTS ONLY public.purchase_invoice_items DROP CONSTRAINT IF EXISTS purchase_invoice_items_stock_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.purchase_invoice_items DROP CONSTRAINT IF EXISTS purchase_invoice_items_purchase_request_id_fkey;
ALTER TABLE IF EXISTS ONLY public.people_accounts DROP CONSTRAINT IF EXISTS people_accounts_created_by_fkey;
ALTER TABLE IF EXISTS ONLY public.payments DROP CONSTRAINT IF EXISTS payments_released_by_fkey;
ALTER TABLE IF EXISTS ONLY public.payments DROP CONSTRAINT IF EXISTS payments_purchase_request_id_fkey;
ALTER TABLE IF EXISTS ONLY public.payments DROP CONSTRAINT IF EXISTS payments_prepared_by_fkey;
ALTER TABLE IF EXISTS ONLY public.payments DROP CONSTRAINT IF EXISTS payments_approved_by_fkey;
ALTER TABLE IF EXISTS ONLY public.payment_price_adjustments DROP CONSTRAINT IF EXISTS payment_price_adjustments_purchase_request_id_fkey;
ALTER TABLE IF EXISTS ONLY public.payment_price_adjustments DROP CONSTRAINT IF EXISTS payment_price_adjustments_purchase_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.payment_price_adjustments DROP CONSTRAINT IF EXISTS payment_price_adjustments_payment_id_fkey;
ALTER TABLE IF EXISTS ONLY public.payment_price_adjustments DROP CONSTRAINT IF EXISTS payment_price_adjustments_actor_id_fkey;
ALTER TABLE IF EXISTS ONLY public.payment_invoice_reads DROP CONSTRAINT IF EXISTS payment_invoice_reads_user_id_fkey;
ALTER TABLE IF EXISTS ONLY public.payment_invoice_reads DROP CONSTRAINT IF EXISTS payment_invoice_reads_purchase_request_id_fkey;
ALTER TABLE IF EXISTS ONLY public.kitchen_supply_movements DROP CONSTRAINT IF EXISTS kitchen_supply_movements_supply_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.kitchen_supply_movements DROP CONSTRAINT IF EXISTS kitchen_supply_movements_actor_id_fkey;
ALTER TABLE IF EXISTS ONLY public.kitchen_handoff_reconciliations DROP CONSTRAINT IF EXISTS kitchen_handoff_reconciliations_trigger_receipt_id_fkey;
ALTER TABLE IF EXISTS ONLY public.kitchen_handoff_reconciliations DROP CONSTRAINT IF EXISTS kitchen_handoff_reconciliations_stock_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.item_price_history DROP CONSTRAINT IF EXISTS item_price_history_stock_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.item_price_history DROP CONSTRAINT IF EXISTS item_price_history_delivery_id_fkey;
ALTER TABLE IF EXISTS ONLY public.item_price_history DROP CONSTRAINT IF EXISTS item_price_history_changed_by_fkey;
ALTER TABLE IF EXISTS ONLY public.inventory_preferences DROP CONSTRAINT IF EXISTS inventory_preferences_stock_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.inventory_ledger DROP CONSTRAINT IF EXISTS inventory_ledger_stock_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.inventory_ledger DROP CONSTRAINT IF EXISTS inventory_ledger_actor_id_fkey;
ALTER TABLE IF EXISTS ONLY public.hermes_purchase_orders DROP CONSTRAINT IF EXISTS hermes_purchase_orders_purchase_request_id_fkey;
ALTER TABLE IF EXISTS ONLY public.eod_spoilage_entries DROP CONSTRAINT IF EXISTS eod_spoilage_entries_stock_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.eod_spoilage_entries DROP CONSTRAINT IF EXISTS eod_spoilage_entries_service_log_id_fkey;
ALTER TABLE IF EXISTS ONLY public.eod_spoilage_entries DROP CONSTRAINT IF EXISTS eod_spoilage_entries_eod_report_id_fkey;
ALTER TABLE IF EXISTS ONLY public.eod_spoilage_entries DROP CONSTRAINT IF EXISTS eod_spoilage_entries_created_by_fkey;
ALTER TABLE IF EXISTS ONLY public.eod_review_events DROP CONSTRAINT IF EXISTS eod_review_events_revision_id_eod_report_id_fkey;
ALTER TABLE IF EXISTS ONLY public.eod_review_events DROP CONSTRAINT IF EXISTS eod_review_events_reviewer_id_fkey;
ALTER TABLE IF EXISTS ONLY public.eod_review_events DROP CONSTRAINT IF EXISTS eod_review_events_eod_report_id_fkey;
ALTER TABLE IF EXISTS ONLY public.eod_reports DROP CONSTRAINT IF EXISTS eod_reports_submitted_by_fkey;
ALTER TABLE IF EXISTS ONLY public.eod_reports DROP CONSTRAINT IF EXISTS eod_reports_reviewer_id_fkey;
ALTER TABLE IF EXISTS ONLY public.eod_report_revisions DROP CONSTRAINT IF EXISTS eod_report_revisions_eod_report_id_fkey;
ALTER TABLE IF EXISTS ONLY public.eod_report_revisions DROP CONSTRAINT IF EXISTS eod_report_revisions_actor_id_fkey;
ALTER TABLE IF EXISTS ONLY public.dish_ingredient_links DROP CONSTRAINT IF EXISTS dish_ingredient_links_ingredient_id_fkey;
ALTER TABLE IF EXISTS ONLY public.dish_ingredient_links DROP CONSTRAINT IF EXISTS dish_ingredient_links_dish_id_fkey;
ALTER TABLE IF EXISTS ONLY public.delivery_items DROP CONSTRAINT IF EXISTS delivery_items_stock_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.delivery_items DROP CONSTRAINT IF EXISTS delivery_items_delivery_id_fkey;
ALTER TABLE IF EXISTS ONLY public.deliveries DROP CONSTRAINT IF EXISTS deliveries_received_by_fkey;
ALTER TABLE IF EXISTS ONLY public.deliveries DROP CONSTRAINT IF EXISTS deliveries_quality_confirmed_by_fkey;
ALTER TABLE IF EXISTS ONLY public.deliveries DROP CONSTRAINT IF EXISTS deliveries_purchase_request_id_fkey;
ALTER TABLE IF EXISTS ONLY public.custody_receipts DROP CONSTRAINT IF EXISTS custody_receipts_correction_of_fkey;
ALTER TABLE IF EXISTS ONLY public.custody_receipts DROP CONSTRAINT IF EXISTS custody_receipts_actor_id_fkey;
ALTER TABLE IF EXISTS ONLY public.bookings DROP CONSTRAINT IF EXISTS bookings_created_by_fkey;
ALTER TABLE IF EXISTS ONLY public.booking_sms DROP CONSTRAINT IF EXISTS booking_sms_booking_id_fkey;
ALTER TABLE IF EXISTS ONLY public.batches DROP CONSTRAINT IF EXISTS batches_stock_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.batches DROP CONSTRAINT IF EXISTS batches_dish_id_fkey;
ALTER TABLE IF EXISTS ONLY public.batches DROP CONSTRAINT IF EXISTS batches_created_by_fkey;
ALTER TABLE IF EXISTS ONLY public.audit_log DROP CONSTRAINT IF EXISTS audit_log_actor_id_fkey;
ALTER TABLE IF EXISTS ONLY public.approvals DROP CONSTRAINT IF EXISTS approvals_reviewed_by_fkey;
ALTER TABLE IF EXISTS ONLY public.approvals DROP CONSTRAINT IF EXISTS approvals_requested_by_fkey;
ALTER TABLE IF EXISTS ONLY public.approvals DROP CONSTRAINT IF EXISTS approvals_purchase_item_id_fkey;
ALTER TABLE IF EXISTS ONLY public.approvals DROP CONSTRAINT IF EXISTS approvals_invoice_id_fkey;
ALTER TABLE IF EXISTS ONLY public.alerts DROP CONSTRAINT IF EXISTS alerts_acknowledged_by_fkey;
DROP TRIGGER IF EXISTS immutable_eod_revisions ON public.eod_report_revisions;
DROP TRIGGER IF EXISTS immutable_eod_reviews ON public.eod_review_events;
DROP TRIGGER IF EXISTS append_only_price_history ON public.item_price_history;
DROP INDEX IF EXISTS public.takeout_items_name_unique;
DROP INDEX IF EXISTS public.table_booking_active_seats;
DROP INDEX IF EXISTS public.people_accounts_username_unique;
DROP INDEX IF EXISTS public.people_accounts_user_id_unique;
DROP INDEX IF EXISTS public.one_pending_replenishment;
DROP INDEX IF EXISTS public.kitchen_supply_movements_recent;
DROP INDEX IF EXISTS public.kitchen_supply_items_name_unique;
DROP INDEX IF EXISTS public.item_price_history_item_effective;
DROP INDEX IF EXISTS public.invoice_items_stock;
DROP INDEX IF EXISTS public.booking_payment_reference_unique;
DROP INDEX IF EXISTS public.approvals_pending_recent;
ALTER TABLE IF EXISTS ONLY public.users DROP CONSTRAINT IF EXISTS users_pkey;
ALTER TABLE IF EXISTS ONLY public.takeout_movements DROP CONSTRAINT IF EXISTS takeout_movements_pkey;
ALTER TABLE IF EXISTS ONLY public.takeout_items DROP CONSTRAINT IF EXISTS takeout_items_pkey;
ALTER TABLE IF EXISTS ONLY public.table_bookings DROP CONSTRAINT IF EXISTS table_bookings_submission_key_key;
ALTER TABLE IF EXISTS ONLY public.table_bookings DROP CONSTRAINT IF EXISTS table_bookings_reference_key;
ALTER TABLE IF EXISTS ONLY public.table_bookings DROP CONSTRAINT IF EXISTS table_bookings_pkey;
ALTER TABLE IF EXISTS ONLY public.suppliers DROP CONSTRAINT IF EXISTS suppliers_pkey;
ALTER TABLE IF EXISTS ONLY public.stock_items DROP CONSTRAINT IF EXISTS stock_items_pkey;
ALTER TABLE IF EXISTS ONLY public.stock_items DROP CONSTRAINT IF EXISTS stock_items_name_key;
ALTER TABLE IF EXISTS ONLY public.settings DROP CONSTRAINT IF EXISTS settings_pkey;
ALTER TABLE IF EXISTS ONLY public.service_logs DROP CONSTRAINT IF EXISTS service_logs_pkey;
ALTER TABLE IF EXISTS ONLY public.saved_submissions DROP CONSTRAINT IF EXISTS saved_submissions_pkey;
ALTER TABLE IF EXISTS ONLY public.reversible_entries DROP CONSTRAINT IF EXISTS reversible_entries_source_type_source_reference_key;
ALTER TABLE IF EXISTS ONLY public.reversible_entries DROP CONSTRAINT IF EXISTS reversible_entries_pkey;
ALTER TABLE IF EXISTS ONLY public.reversals DROP CONSTRAINT IF EXISTS reversals_pkey;
ALTER TABLE IF EXISTS ONLY public.requests DROP CONSTRAINT IF EXISTS requests_reference_key;
ALTER TABLE IF EXISTS ONLY public.requests DROP CONSTRAINT IF EXISTS requests_pkey;
ALTER TABLE IF EXISTS ONLY public.request_items DROP CONSTRAINT IF EXISTS request_items_pkey;
ALTER TABLE IF EXISTS public.purchase_requests DROP CONSTRAINT IF EXISTS purchase_requests_status_check;
ALTER TABLE IF EXISTS ONLY public.purchase_requests DROP CONSTRAINT IF EXISTS purchase_requests_reference_key;
ALTER TABLE IF EXISTS ONLY public.purchase_requests DROP CONSTRAINT IF EXISTS purchase_requests_pkey;
ALTER TABLE IF EXISTS ONLY public.purchase_items DROP CONSTRAINT IF EXISTS purchase_items_pkey;
ALTER TABLE IF EXISTS ONLY public.purchase_invoices DROP CONSTRAINT IF EXISTS purchase_invoices_pkey;
ALTER TABLE IF EXISTS ONLY public.purchase_invoice_items DROP CONSTRAINT IF EXISTS purchase_invoice_items_pkey;
ALTER TABLE IF EXISTS ONLY public.people_accounts DROP CONSTRAINT IF EXISTS people_accounts_pkey;
ALTER TABLE IF EXISTS ONLY public.payments DROP CONSTRAINT IF EXISTS payments_reference_key;
ALTER TABLE IF EXISTS ONLY public.payments DROP CONSTRAINT IF EXISTS payments_pkey;
ALTER TABLE IF EXISTS ONLY public.payment_price_adjustments DROP CONSTRAINT IF EXISTS payment_price_adjustments_pkey;
ALTER TABLE IF EXISTS ONLY public.payment_invoice_reads DROP CONSTRAINT IF EXISTS payment_invoice_reads_pkey;
ALTER TABLE IF EXISTS ONLY public.kitchen_supply_movements DROP CONSTRAINT IF EXISTS kitchen_supply_movements_pkey;
ALTER TABLE IF EXISTS ONLY public.kitchen_supply_items DROP CONSTRAINT IF EXISTS kitchen_supply_items_pkey;
ALTER TABLE IF EXISTS ONLY public.kitchen_handoff_reconciliations DROP CONSTRAINT IF EXISTS kitchen_handoff_reconciliations_pkey;
ALTER TABLE IF EXISTS ONLY public.item_price_history DROP CONSTRAINT IF EXISTS item_price_history_pkey;
ALTER TABLE IF EXISTS ONLY public.inventory_preferences DROP CONSTRAINT IF EXISTS inventory_preferences_pkey;
ALTER TABLE IF EXISTS ONLY public.inventory_ledger DROP CONSTRAINT IF EXISTS inventory_ledger_pkey;
ALTER TABLE IF EXISTS ONLY public.hermes_purchase_orders DROP CONSTRAINT IF EXISTS hermes_purchase_orders_purchase_request_id_key;
ALTER TABLE IF EXISTS ONLY public.hermes_purchase_orders DROP CONSTRAINT IF EXISTS hermes_purchase_orders_pkey;
ALTER TABLE IF EXISTS ONLY public.eod_spoilage_entries DROP CONSTRAINT IF EXISTS eod_spoilage_entries_pkey;
ALTER TABLE IF EXISTS ONLY public.eod_spoilage_entries DROP CONSTRAINT IF EXISTS eod_spoilage_entries_eod_report_id_service_log_id_key;
ALTER TABLE IF EXISTS ONLY public.eod_review_events DROP CONSTRAINT IF EXISTS eod_review_events_pkey;
ALTER TABLE IF EXISTS ONLY public.eod_reports DROP CONSTRAINT IF EXISTS eod_reports_submitted_by_role_report_date_service_key;
ALTER TABLE IF EXISTS ONLY public.eod_reports DROP CONSTRAINT IF EXISTS eod_reports_reference_key;
ALTER TABLE IF EXISTS ONLY public.eod_reports DROP CONSTRAINT IF EXISTS eod_reports_pkey;
ALTER TABLE IF EXISTS ONLY public.eod_report_revisions DROP CONSTRAINT IF EXISTS eod_report_revisions_pkey;
ALTER TABLE IF EXISTS ONLY public.eod_report_revisions DROP CONSTRAINT IF EXISTS eod_report_revisions_id_eod_report_id_key;
ALTER TABLE IF EXISTS ONLY public.eod_report_revisions DROP CONSTRAINT IF EXISTS eod_report_revisions_eod_report_id_revision_number_key;
ALTER TABLE IF EXISTS ONLY public.dish_ingredient_links DROP CONSTRAINT IF EXISTS dish_ingredient_links_pkey;
ALTER TABLE IF EXISTS ONLY public.dining_tables DROP CONSTRAINT IF EXISTS dining_tables_pkey;
ALTER TABLE IF EXISTS ONLY public.dining_tables DROP CONSTRAINT IF EXISTS dining_tables_name_key;
ALTER TABLE IF EXISTS ONLY public.delivery_items DROP CONSTRAINT IF EXISTS delivery_items_pkey;
ALTER TABLE IF EXISTS ONLY public.deliveries DROP CONSTRAINT IF EXISTS deliveries_reference_key;
ALTER TABLE IF EXISTS ONLY public.deliveries DROP CONSTRAINT IF EXISTS deliveries_pkey;
ALTER TABLE IF EXISTS ONLY public.custody_receipts DROP CONSTRAINT IF EXISTS custody_receipts_receipt_number_key;
ALTER TABLE IF EXISTS ONLY public.custody_receipts DROP CONSTRAINT IF EXISTS custody_receipts_pkey;
ALTER TABLE IF EXISTS ONLY public.bookings DROP CONSTRAINT IF EXISTS bookings_reference_key;
ALTER TABLE IF EXISTS ONLY public.bookings DROP CONSTRAINT IF EXISTS bookings_pkey;
ALTER TABLE IF EXISTS ONLY public.booking_sms DROP CONSTRAINT IF EXISTS booking_sms_pkey;
ALTER TABLE IF EXISTS ONLY public.batches DROP CONSTRAINT IF EXISTS batches_reference_key;
ALTER TABLE IF EXISTS ONLY public.batches DROP CONSTRAINT IF EXISTS batches_pkey;
ALTER TABLE IF EXISTS ONLY public.audit_log DROP CONSTRAINT IF EXISTS audit_log_pkey;
ALTER TABLE IF EXISTS ONLY public.approvals DROP CONSTRAINT IF EXISTS approvals_pkey;
ALTER TABLE IF EXISTS ONLY public.alerts DROP CONSTRAINT IF EXISTS alerts_pkey;
ALTER TABLE IF EXISTS public.takeout_movements ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.takeout_items ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.table_bookings ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.suppliers ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.stock_items ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.service_logs ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.requests ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.request_items ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.purchase_requests ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.purchase_items ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.people_accounts ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.payments ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.payment_price_adjustments ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.kitchen_supply_movements ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.kitchen_supply_items ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.kitchen_handoff_reconciliations ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.item_price_history ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.inventory_ledger ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.hermes_purchase_orders ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.eod_spoilage_entries ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.eod_review_events ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.eod_reports ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.eod_report_revisions ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.dining_tables ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.delivery_items ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.deliveries ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.custody_receipts ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.bookings ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.batches ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.audit_log ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.approvals ALTER COLUMN id DROP DEFAULT;
ALTER TABLE IF EXISTS public.alerts ALTER COLUMN id DROP DEFAULT;
DROP TABLE IF EXISTS public.users;
DROP SEQUENCE IF EXISTS public.takeout_movements_id_seq;
DROP TABLE IF EXISTS public.takeout_movements;
DROP SEQUENCE IF EXISTS public.takeout_items_id_seq;
DROP TABLE IF EXISTS public.takeout_items;
DROP SEQUENCE IF EXISTS public.table_bookings_id_seq;
DROP TABLE IF EXISTS public.table_bookings;
DROP SEQUENCE IF EXISTS public.suppliers_id_seq;
DROP TABLE IF EXISTS public.suppliers;
DROP SEQUENCE IF EXISTS public.stock_items_id_seq;
DROP TABLE IF EXISTS public.stock_items;
DROP TABLE IF EXISTS public.settings;
DROP SEQUENCE IF EXISTS public.service_logs_id_seq;
DROP TABLE IF EXISTS public.service_logs;
DROP TABLE IF EXISTS public.saved_submissions;
DROP TABLE IF EXISTS public.reversible_entries;
DROP TABLE IF EXISTS public.reversals;
DROP SEQUENCE IF EXISTS public.requests_id_seq;
DROP TABLE IF EXISTS public.requests;
DROP SEQUENCE IF EXISTS public.request_items_id_seq;
DROP TABLE IF EXISTS public.request_items;
DROP SEQUENCE IF EXISTS public.purchase_requests_id_seq;
DROP TABLE IF EXISTS public.purchase_requests;
DROP SEQUENCE IF EXISTS public.purchase_items_id_seq;
DROP TABLE IF EXISTS public.purchase_items;
DROP TABLE IF EXISTS public.purchase_invoices;
DROP TABLE IF EXISTS public.purchase_invoice_items;
DROP SEQUENCE IF EXISTS public.people_accounts_id_seq;
DROP TABLE IF EXISTS public.people_accounts;
DROP SEQUENCE IF EXISTS public.payments_id_seq;
DROP TABLE IF EXISTS public.payments;
DROP SEQUENCE IF EXISTS public.payment_price_adjustments_id_seq;
DROP TABLE IF EXISTS public.payment_price_adjustments;
DROP TABLE IF EXISTS public.payment_invoice_reads;
DROP SEQUENCE IF EXISTS public.kitchen_supply_movements_id_seq;
DROP TABLE IF EXISTS public.kitchen_supply_movements;
DROP SEQUENCE IF EXISTS public.kitchen_supply_items_id_seq;
DROP TABLE IF EXISTS public.kitchen_supply_items;
DROP SEQUENCE IF EXISTS public.kitchen_handoff_reconciliations_id_seq;
DROP TABLE IF EXISTS public.kitchen_handoff_reconciliations;
DROP SEQUENCE IF EXISTS public.item_price_history_id_seq;
DROP TABLE IF EXISTS public.item_price_history;
DROP TABLE IF EXISTS public.inventory_preferences;
DROP SEQUENCE IF EXISTS public.inventory_ledger_id_seq;
DROP TABLE IF EXISTS public.inventory_ledger;
DROP SEQUENCE IF EXISTS public.hermes_purchase_orders_id_seq;
DROP TABLE IF EXISTS public.hermes_purchase_orders;
DROP SEQUENCE IF EXISTS public.eod_spoilage_entries_id_seq;
DROP TABLE IF EXISTS public.eod_spoilage_entries;
DROP SEQUENCE IF EXISTS public.eod_review_events_id_seq;
DROP TABLE IF EXISTS public.eod_review_events;
DROP SEQUENCE IF EXISTS public.eod_reports_id_seq;
DROP TABLE IF EXISTS public.eod_reports;
DROP SEQUENCE IF EXISTS public.eod_report_revisions_id_seq;
DROP TABLE IF EXISTS public.eod_report_revisions;
DROP TABLE IF EXISTS public.dish_ingredient_links;
DROP SEQUENCE IF EXISTS public.dining_tables_id_seq;
DROP TABLE IF EXISTS public.dining_tables;
DROP SEQUENCE IF EXISTS public.delivery_items_id_seq;
DROP TABLE IF EXISTS public.delivery_items;
DROP SEQUENCE IF EXISTS public.deliveries_id_seq;
DROP TABLE IF EXISTS public.deliveries;
DROP SEQUENCE IF EXISTS public.custody_receipts_id_seq;
DROP TABLE IF EXISTS public.custody_receipts;
DROP SEQUENCE IF EXISTS public.bookings_id_seq;
DROP TABLE IF EXISTS public.bookings;
DROP TABLE IF EXISTS public.booking_sms;
DROP SEQUENCE IF EXISTS public.batches_id_seq;
DROP TABLE IF EXISTS public.batches;
DROP SEQUENCE IF EXISTS public.audit_log_id_seq;
DROP TABLE IF EXISTS public.audit_log;
DROP SEQUENCE IF EXISTS public.approvals_id_seq;
DROP TABLE IF EXISTS public.approvals;
DROP SEQUENCE IF EXISTS public.alerts_id_seq;
DROP TABLE IF EXISTS public.alerts;
DROP FUNCTION IF EXISTS public.reject_price_history_change();
DROP FUNCTION IF EXISTS public.reject_eod_history_change();
DROP SCHEMA IF EXISTS public;
--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA public;


--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: reject_eod_history_change(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reject_eod_history_change() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN RAISE EXCEPTION 'EOD history is immutable'; END $$;


--
-- Name: reject_price_history_change(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reject_price_history_change() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
  BEGIN RAISE EXCEPTION 'Price history is append-only'; END $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: alerts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.alerts (
    id integer NOT NULL,
    type text NOT NULL,
    message text NOT NULL,
    target_role text NOT NULL,
    source_reference text,
    status text DEFAULT 'OPEN'::text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    acknowledged_by text,
    acknowledged_at timestamp with time zone
);


--
-- Name: alerts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.alerts_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: alerts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.alerts_id_seq OWNED BY public.alerts.id;


--
-- Name: approvals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.approvals (
    id integer NOT NULL,
    invoice_id integer NOT NULL,
    requested_by text NOT NULL,
    type text NOT NULL,
    original_price numeric(16,2) NOT NULL,
    requested_price numeric(16,2) NOT NULL,
    quantity double precision DEFAULT 0 NOT NULL,
    status text DEFAULT 'Pending'::text NOT NULL,
    reason text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    purchase_item_id integer,
    reviewed_by text,
    reviewed_at timestamp with time zone,
    CONSTRAINT approvals_original_price_check CHECK ((original_price >= (0)::numeric)),
    CONSTRAINT approvals_quantity_check CHECK ((quantity >= (0)::double precision)),
    CONSTRAINT approvals_requested_price_check CHECK ((requested_price >= (0)::numeric))
);


--
-- Name: approvals_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.approvals_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: approvals_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.approvals_id_seq OWNED BY public.approvals.id;


--
-- Name: audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_log (
    id integer NOT NULL,
    actor_id text NOT NULL,
    action text NOT NULL,
    entity_type text NOT NULL,
    entity_id text NOT NULL,
    details_json text DEFAULT '{}'::text NOT NULL,
    created_at timestamp with time zone NOT NULL
);


--
-- Name: audit_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_log_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_log_id_seq OWNED BY public.audit_log.id;


--
-- Name: batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.batches (
    id integer NOT NULL,
    reference text NOT NULL,
    stock_item_id integer NOT NULL,
    raw_kilos double precision NOT NULL,
    cooked_kilos double precision NOT NULL,
    freezer_kilos double precision DEFAULT 0 NOT NULL,
    service text NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    dish_id integer
);


--
-- Name: batches_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.batches_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: batches_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.batches_id_seq OWNED BY public.batches.id;


--
-- Name: booking_sms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.booking_sms (
    booking_id integer NOT NULL,
    phone text NOT NULL,
    message text NOT NULL,
    status text DEFAULT 'PENDING'::text NOT NULL,
    provider_id text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    sent_at timestamp with time zone
);


--
-- Name: bookings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bookings (
    id integer NOT NULL,
    reference text NOT NULL,
    customer_name text NOT NULL,
    headcount integer NOT NULL,
    service_date text NOT NULL,
    discount double precision DEFAULT 0 NOT NULL,
    status text DEFAULT 'BOOKED'::text NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone NOT NULL
);


--
-- Name: bookings_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.bookings_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: bookings_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.bookings_id_seq OWNED BY public.bookings.id;


--
-- Name: custody_receipts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.custody_receipts (
    id integer NOT NULL,
    receipt_number text NOT NULL,
    source_type text NOT NULL,
    source_reference text NOT NULL,
    action text NOT NULL,
    actor_id text NOT NULL,
    actor_role text NOT NULL,
    station text NOT NULL,
    device_id text NOT NULL,
    items_json text DEFAULT '[]'::text NOT NULL,
    kilos double precision DEFAULT 0 NOT NULL,
    condition text,
    photo_path text,
    correction_of integer,
    created_at timestamp with time zone NOT NULL
);


--
-- Name: custody_receipts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.custody_receipts_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: custody_receipts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.custody_receipts_id_seq OWNED BY public.custody_receipts.id;


--
-- Name: deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.deliveries (
    id integer NOT NULL,
    reference text NOT NULL,
    purchase_request_id integer,
    supplier_name text NOT NULL,
    status text DEFAULT 'EXPECTED'::text NOT NULL,
    eta text,
    receipt_photo text,
    notes text,
    received_by text,
    quality_confirmed_by text,
    created_at timestamp with time zone NOT NULL,
    received_at timestamp with time zone
);


--
-- Name: deliveries_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.deliveries_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: deliveries_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.deliveries_id_seq OWNED BY public.deliveries.id;


--
-- Name: delivery_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.delivery_items (
    id integer NOT NULL,
    delivery_id integer NOT NULL,
    stock_item_id integer NOT NULL,
    ordered_kilos double precision NOT NULL,
    accepted_kilos double precision DEFAULT 0 NOT NULL,
    rejected_kilos double precision DEFAULT 0 NOT NULL,
    condition text DEFAULT 'PENDING'::text NOT NULL
);


--
-- Name: delivery_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.delivery_items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: delivery_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.delivery_items_id_seq OWNED BY public.delivery_items.id;


--
-- Name: dining_tables; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dining_tables (
    id integer NOT NULL,
    name text NOT NULL,
    capacity integer NOT NULL,
    kind text NOT NULL,
    CONSTRAINT dining_tables_capacity_check CHECK ((capacity > 0)),
    CONSTRAINT dining_tables_kind_check CHECK ((kind = ANY (ARRAY['LONG'::text, 'STANDARD'::text, 'ROOM'::text])))
);


--
-- Name: dining_tables_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.dining_tables_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: dining_tables_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.dining_tables_id_seq OWNED BY public.dining_tables.id;


--
-- Name: dish_ingredient_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dish_ingredient_links (
    dish_id integer NOT NULL,
    ingredient_id integer NOT NULL,
    CONSTRAINT dish_ingredient_links_check CHECK ((dish_id <> ingredient_id))
);


--
-- Name: eod_report_revisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eod_report_revisions (
    id integer NOT NULL,
    eod_report_id integer NOT NULL,
    revision_number integer NOT NULL,
    legacy_baseline boolean NOT NULL,
    report_snapshot jsonb NOT NULL,
    spoilage_snapshot jsonb NOT NULL,
    stock_snapshot jsonb,
    actor_id text NOT NULL,
    captured_at timestamp with time zone NOT NULL,
    CONSTRAINT eod_report_revisions_revision_number_check CHECK ((revision_number > 0))
);


--
-- Name: eod_report_revisions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.eod_report_revisions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: eod_report_revisions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.eod_report_revisions_id_seq OWNED BY public.eod_report_revisions.id;


--
-- Name: eod_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eod_reports (
    id integer NOT NULL,
    reference text NOT NULL,
    submitted_by text NOT NULL,
    role text NOT NULL,
    report_date date NOT NULL,
    service text NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'SUBMITTED'::text NOT NULL,
    reviewer_id text,
    reviewer_note text,
    created_at timestamp with time zone NOT NULL,
    reviewed_at timestamp with time zone,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT eod_reports_role_check CHECK ((role = ANY (ARRAY['WAITER'::text, 'KITCHEN'::text, 'ACCOUNTANT'::text]))),
    CONSTRAINT eod_reports_service_check CHECK ((service = ANY (ARRAY['ALL'::text, 'LUNCH'::text, 'DINNER'::text, 'CATERING'::text]))),
    CONSTRAINT eod_reports_status_check CHECK ((status = ANY (ARRAY['SUBMITTED'::text, 'CORRECTION_REQUESTED'::text, 'RESUBMITTED'::text, 'REVIEWED'::text])))
);


--
-- Name: eod_reports_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.eod_reports_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: eod_reports_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.eod_reports_id_seq OWNED BY public.eod_reports.id;


--
-- Name: eod_review_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eod_review_events (
    id integer NOT NULL,
    eod_report_id integer NOT NULL,
    revision_id integer NOT NULL,
    action text NOT NULL,
    reviewer_id text NOT NULL,
    note text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT eod_review_events_action_check CHECK ((action = ANY (ARRAY['correction'::text, 'review'::text])))
);


--
-- Name: eod_review_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.eod_review_events_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: eod_review_events_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.eod_review_events_id_seq OWNED BY public.eod_review_events.id;


--
-- Name: eod_spoilage_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eod_spoilage_entries (
    id integer NOT NULL,
    eod_report_id integer NOT NULL,
    service_log_id integer NOT NULL,
    stock_item_id integer NOT NULL,
    kilos double precision NOT NULL,
    reason text NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT eod_spoilage_entries_kilos_check CHECK (((kilos > (0)::double precision) AND (kilos < 'Infinity'::double precision))),
    CONSTRAINT eod_spoilage_entries_reason_check CHECK ((TRIM(BOTH FROM reason) <> ''::text))
);


--
-- Name: eod_spoilage_entries_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.eod_spoilage_entries_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: eod_spoilage_entries_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.eod_spoilage_entries_id_seq OWNED BY public.eod_spoilage_entries.id;


--
-- Name: hermes_purchase_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hermes_purchase_orders (
    id integer NOT NULL,
    purchase_request_id integer NOT NULL,
    status text DEFAULT 'AWAITING_CONNECTOR'::text NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    sent_at timestamp with time zone,
    CONSTRAINT hermes_purchase_orders_status_check CHECK ((status = ANY (ARRAY['AWAITING_CONNECTOR'::text, 'SENT'::text, 'FAILED'::text])))
);


--
-- Name: hermes_purchase_orders_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hermes_purchase_orders_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hermes_purchase_orders_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hermes_purchase_orders_id_seq OWNED BY public.hermes_purchase_orders.id;


--
-- Name: inventory_ledger; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inventory_ledger (
    id integer NOT NULL,
    stock_item_id integer NOT NULL,
    action text NOT NULL,
    kilos double precision NOT NULL,
    reference text NOT NULL,
    actor_id text NOT NULL,
    created_at timestamp with time zone NOT NULL
);


--
-- Name: inventory_ledger_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.inventory_ledger_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: inventory_ledger_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.inventory_ledger_id_seq OWNED BY public.inventory_ledger.id;


--
-- Name: inventory_preferences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inventory_preferences (
    stock_item_id integer NOT NULL,
    visible integer DEFAULT 1 NOT NULL,
    removed integer DEFAULT 0 NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);


--
-- Name: item_price_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.item_price_history (
    id integer NOT NULL,
    stock_item_id integer NOT NULL,
    price double precision NOT NULL,
    effective_date date NOT NULL,
    source text NOT NULL,
    delivery_id integer,
    changed_by text NOT NULL,
    note text,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT item_price_history_price_check CHECK ((price >= (0)::double precision)),
    CONSTRAINT item_price_history_source_check CHECK ((source = ANY (ARRAY['PURCHASE'::text, 'MANUAL'::text])))
);


--
-- Name: item_price_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.item_price_history_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: item_price_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.item_price_history_id_seq OWNED BY public.item_price_history.id;


--
-- Name: kitchen_handoff_reconciliations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kitchen_handoff_reconciliations (
    id integer NOT NULL,
    report_date date NOT NULL,
    service text,
    stock_item_id integer NOT NULL,
    released_kilos double precision NOT NULL,
    received_kilos double precision NOT NULL,
    discrepancy_kilos double precision NOT NULL,
    trigger_receipt_id integer NOT NULL,
    created_at timestamp with time zone NOT NULL
);


--
-- Name: kitchen_handoff_reconciliations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.kitchen_handoff_reconciliations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: kitchen_handoff_reconciliations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.kitchen_handoff_reconciliations_id_seq OWNED BY public.kitchen_handoff_reconciliations.id;


--
-- Name: kitchen_supply_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kitchen_supply_items (
    id integer NOT NULL,
    name text NOT NULL,
    category text NOT NULL,
    unit text NOT NULL,
    usual_price numeric(16,2) DEFAULT 0 NOT NULL,
    reorder_point numeric(16,3) DEFAULT 0 NOT NULL,
    storeroom_on_hand numeric(16,3) DEFAULT 0 NOT NULL,
    kitchen_on_hand numeric(16,3) DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT kitchen_supply_items_category_check CHECK ((category = ANY (ARRAY['CLEANING'::text, 'PACKAGING'::text, 'FUEL'::text, 'OTHER'::text]))),
    CONSTRAINT kitchen_supply_items_kitchen_on_hand_check CHECK (((kitchen_on_hand >= (0)::numeric) AND (kitchen_on_hand <= (1000000)::numeric))),
    CONSTRAINT kitchen_supply_items_reorder_point_check CHECK (((reorder_point >= (0)::numeric) AND (reorder_point <= (1000000)::numeric))),
    CONSTRAINT kitchen_supply_items_storeroom_on_hand_check CHECK (((storeroom_on_hand >= (0)::numeric) AND (storeroom_on_hand <= (1000000)::numeric))),
    CONSTRAINT kitchen_supply_items_usual_price_check CHECK ((usual_price >= (0)::numeric))
);


--
-- Name: kitchen_supply_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.kitchen_supply_items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: kitchen_supply_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.kitchen_supply_items_id_seq OWNED BY public.kitchen_supply_items.id;


--
-- Name: kitchen_supply_movements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kitchen_supply_movements (
    id integer NOT NULL,
    supply_item_id integer NOT NULL,
    action text NOT NULL,
    quantity numeric(16,3) NOT NULL,
    unit text NOT NULL,
    storeroom_delta numeric(16,3) NOT NULL,
    kitchen_delta numeric(16,3) NOT NULL,
    actor_id text NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    batch_reference text,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT kitchen_supply_movements_action_check CHECK ((action = ANY (ARRAY['RECEIVE'::text, 'ISSUE'::text, 'RETURN'::text, 'USE'::text, 'WASTE'::text]))),
    CONSTRAINT kitchen_supply_movements_quantity_check CHECK (((quantity > (0)::numeric) AND (quantity <= (1000000)::numeric)))
);


--
-- Name: kitchen_supply_movements_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.kitchen_supply_movements_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: kitchen_supply_movements_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.kitchen_supply_movements_id_seq OWNED BY public.kitchen_supply_movements.id;


--
-- Name: payment_invoice_reads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_invoice_reads (
    user_id text NOT NULL,
    purchase_request_id integer NOT NULL,
    is_read boolean DEFAULT true NOT NULL,
    read_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: payment_price_adjustments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_price_adjustments (
    id integer NOT NULL,
    payment_id integer NOT NULL,
    purchase_request_id integer NOT NULL,
    purchase_item_id integer,
    original_price numeric(16,2) NOT NULL,
    actual_paid_price numeric(16,2) NOT NULL,
    reason_for_change text,
    actor_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payment_price_adjustments_actual_paid_price_check CHECK ((actual_paid_price >= (0)::numeric)),
    CONSTRAINT payment_price_adjustments_original_price_check CHECK ((original_price >= (0)::numeric)),
    CONSTRAINT payment_price_adjustments_reason_for_change_check CHECK ((reason_for_change = ANY (ARRAY['Market Fluctuation'::text, 'Supplier Discount'::text, 'Correction'::text])))
);


--
-- Name: payment_price_adjustments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.payment_price_adjustments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: payment_price_adjustments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.payment_price_adjustments_id_seq OWNED BY public.payment_price_adjustments.id;


--
-- Name: payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payments (
    id integer NOT NULL,
    reference text NOT NULL,
    purchase_request_id integer NOT NULL,
    amount double precision NOT NULL,
    method text NOT NULL,
    status text DEFAULT 'PENDING_APPROVAL'::text NOT NULL,
    prepared_by text NOT NULL,
    approved_by text,
    released_by text,
    proof_photo text,
    created_at timestamp with time zone NOT NULL,
    approved_at timestamp with time zone,
    released_at timestamp with time zone,
    payment_purpose text DEFAULT 'LEGACY'::text NOT NULL,
    due_date date,
    paid_amount double precision DEFAULT 0 NOT NULL,
    CONSTRAINT payments_amount_check CHECK ((amount >= (0)::double precision)),
    CONSTRAINT payments_method_check CHECK ((method = ANY (ARRAY['CASH'::text, 'BANK'::text, 'GCASH'::text])))
);


--
-- Name: payments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.payments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: payments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.payments_id_seq OWNED BY public.payments.id;


--
-- Name: people_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.people_accounts (
    id integer NOT NULL,
    full_name text NOT NULL,
    username text NOT NULL,
    role text NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    user_id text GENERATED ALWAYS AS (('USR-'::text || (id)::text)) STORED,
    password_hash text,
    CONSTRAINT people_accounts_role_check CHECK ((role = ANY (ARRAY['OWNER'::text, 'MANAGER'::text, 'ACCOUNTANT'::text, 'KITCHEN'::text, 'WAITER'::text, 'ONLINE_MARKETING'::text])))
);


--
-- Name: people_accounts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.people_accounts_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: people_accounts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.people_accounts_id_seq OWNED BY public.people_accounts.id;


--
-- Name: purchase_invoice_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchase_invoice_items (
    purchase_request_id integer NOT NULL,
    stock_item_id integer NOT NULL,
    unit text NOT NULL,
    quantity numeric(18,4) NOT NULL,
    estimated_unit_price numeric(16,4) NOT NULL,
    actual_unit_price numeric(16,2) NOT NULL,
    CONSTRAINT purchase_invoice_items_actual_unit_price_check CHECK ((actual_unit_price >= (0)::numeric)),
    CONSTRAINT purchase_invoice_items_estimated_unit_price_check CHECK ((estimated_unit_price >= (0)::numeric)),
    CONSTRAINT purchase_invoice_items_quantity_check CHECK ((quantity > (0)::numeric))
);


--
-- Name: purchase_invoices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchase_invoices (
    purchase_request_id integer NOT NULL,
    reference text NOT NULL,
    amount numeric(16,2) NOT NULL,
    due_date date NOT NULL,
    file text NOT NULL,
    filename text NOT NULL,
    recorded_by text NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    invoice_date date,
    adjustment numeric(16,2) DEFAULT 0 NOT NULL,
    invoice_time time without time zone,
    CONSTRAINT purchase_invoices_amount_check CHECK ((amount > (0)::numeric))
);


--
-- Name: purchase_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchase_items (
    id integer NOT NULL,
    purchase_request_id integer NOT NULL,
    stock_item_id integer NOT NULL,
    kilos double precision NOT NULL,
    estimated_price double precision DEFAULT 0 NOT NULL,
    draft_price numeric(16,2),
    draft_reason text,
    CONSTRAINT purchase_items_draft_price_check CHECK (((draft_price IS NULL) OR (draft_price >= (0)::numeric))),
    CONSTRAINT purchase_items_kilos_check CHECK ((kilos > (0)::double precision))
);


--
-- Name: purchase_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.purchase_items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: purchase_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.purchase_items_id_seq OWNED BY public.purchase_items.id;


--
-- Name: purchase_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchase_requests (
    id integer NOT NULL,
    reference text NOT NULL,
    request_id integer,
    supplier_id integer,
    status text DEFAULT 'PENDING_APPROVAL'::text NOT NULL,
    total_estimate double precision DEFAULT 0 NOT NULL,
    prepared_by text NOT NULL,
    approved_by text,
    created_at timestamp with time zone NOT NULL,
    approved_at timestamp with time zone,
    due_date date,
    invoice_description text DEFAULT ''::text NOT NULL
);


--
-- Name: purchase_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.purchase_requests_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: purchase_requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.purchase_requests_id_seq OWNED BY public.purchase_requests.id;


--
-- Name: request_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.request_items (
    id integer NOT NULL,
    request_id integer NOT NULL,
    stock_item_id integer NOT NULL,
    kilos double precision NOT NULL,
    unit_price numeric(16,2),
    description text DEFAULT ''::text NOT NULL,
    unit text,
    CONSTRAINT request_items_kilos_check CHECK ((kilos > (0)::double precision)),
    CONSTRAINT request_items_unit_price_check CHECK ((unit_price >= (0)::numeric))
);


--
-- Name: request_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.request_items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: request_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.request_items_id_seq OWNED BY public.request_items.id;


--
-- Name: requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.requests (
    id integer NOT NULL,
    reference text NOT NULL,
    service text NOT NULL,
    requested_by text NOT NULL,
    approved_by text,
    status text DEFAULT 'DRAFT'::text NOT NULL,
    notes text,
    created_at timestamp with time zone NOT NULL,
    approved_at timestamp with time zone,
    received_by text,
    received_at timestamp with time zone,
    replenishment_stock_item_id integer,
    forecast_basis jsonb
);


--
-- Name: requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.requests_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.requests_id_seq OWNED BY public.requests.id;


--
-- Name: reversals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reversals (
    receipt_id integer NOT NULL,
    created_at timestamp with time zone NOT NULL
);


--
-- Name: reversible_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reversible_entries (
    receipt_id integer NOT NULL,
    source_type text NOT NULL,
    source_reference text NOT NULL
);


--
-- Name: saved_submissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.saved_submissions (
    key text NOT NULL,
    fingerprint text NOT NULL,
    status integer NOT NULL,
    response text NOT NULL
);


--
-- Name: service_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.service_logs (
    id integer NOT NULL,
    kind text NOT NULL,
    stock_item_id integer,
    kilos double precision DEFAULT 0 NOT NULL,
    service text,
    decision text,
    reason text,
    actor_id text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    batch_id integer
);


--
-- Name: service_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.service_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: service_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.service_logs_id_seq OWNED BY public.service_logs.id;


--
-- Name: settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.settings (
    key text NOT NULL,
    value text NOT NULL
);


--
-- Name: stock_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stock_items (
    id integer NOT NULL,
    name text NOT NULL,
    category text NOT NULL,
    unit text DEFAULT 'kg'::text NOT NULL,
    on_hand double precision DEFAULT 0 NOT NULL,
    reserved double precision DEFAULT 0 NOT NULL,
    freezer double precision DEFAULT 0 NOT NULL,
    reorder_point double precision DEFAULT 0 NOT NULL,
    usual_price double precision DEFAULT 0 NOT NULL,
    item_type text DEFAULT 'RAW'::text NOT NULL,
    current_price double precision DEFAULT 0 NOT NULL,
    price_updated_at timestamp with time zone,
    CONSTRAINT stock_items_item_type_check CHECK ((item_type = ANY (ARRAY['RAW'::text, 'DISH'::text])))
);


--
-- Name: stock_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.stock_items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: stock_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.stock_items_id_seq OWNED BY public.stock_items.id;


--
-- Name: suppliers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.suppliers (
    id integer NOT NULL,
    name text NOT NULL,
    source_type text DEFAULT 'SUPPLIER'::text NOT NULL,
    active integer DEFAULT 1 NOT NULL,
    bank_name text,
    category text,
    account_name text,
    account_number text,
    payment_instructions text
);


--
-- Name: suppliers_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.suppliers_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: suppliers_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.suppliers_id_seq OWNED BY public.suppliers.id;


--
-- Name: table_bookings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.table_bookings (
    id integer NOT NULL,
    reference text NOT NULL,
    table_id integer NOT NULL,
    service_date date NOT NULL,
    service text NOT NULL,
    customer_name text NOT NULL,
    phone text NOT NULL,
    guests integer NOT NULL,
    status text DEFAULT 'BOOKED'::text NOT NULL,
    submission_key text NOT NULL,
    fingerprint text NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    bundle_id integer,
    payment_state text DEFAULT 'NONE'::text NOT NULL,
    hold_expires_at timestamp with time zone,
    payment_reference text,
    payment_amount numeric(12,2),
    payment_submitted_at timestamp with time zone,
    payment_reviewed_by text,
    payment_reviewed_at timestamp with time zone,
    price_per_guest numeric(12,2),
    booking_total numeric(12,2),
    down_payment numeric(12,2),
    arrival_time text,
    reserved_seats integer NOT NULL,
    CONSTRAINT table_bookings_arrival_time_check CHECK ((arrival_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text)),
    CONSTRAINT table_bookings_guests_check CHECK ((guests > 0)),
    CONSTRAINT table_bookings_payment_state_check CHECK ((payment_state = ANY (ARRAY['NONE'::text, 'AWAITING'::text, 'SUBMITTED'::text, 'CONFIRMED'::text, 'EXPIRED'::text, 'DECLINED'::text]))),
    CONSTRAINT table_bookings_reserved_seats_check CHECK ((reserved_seats >= 0)),
    CONSTRAINT table_bookings_service_check CHECK ((service = ANY (ARRAY['LUNCH'::text, 'DINNER'::text]))),
    CONSTRAINT table_bookings_status_check CHECK ((status = ANY (ARRAY['BOOKED'::text, 'SEATED'::text, 'COMPLETED'::text, 'CANCELLED'::text])))
);


--
-- Name: table_bookings_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.table_bookings_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: table_bookings_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.table_bookings_id_seq OWNED BY public.table_bookings.id;


--
-- Name: takeout_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.takeout_items (
    id integer NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,
    unit text NOT NULL,
    unit_price numeric(16,2) DEFAULT 0 NOT NULL,
    on_hand integer DEFAULT 0 NOT NULL,
    reorder_point integer DEFAULT 0 NOT NULL,
    visible integer DEFAULT 1 NOT NULL,
    removed integer DEFAULT 0 NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT takeout_items_on_hand_check CHECK ((on_hand >= 0)),
    CONSTRAINT takeout_items_reorder_point_check CHECK ((reorder_point >= 0)),
    CONSTRAINT takeout_items_unit_price_check CHECK ((unit_price >= (0)::numeric))
);


--
-- Name: takeout_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.takeout_items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: takeout_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.takeout_items_id_seq OWNED BY public.takeout_items.id;


--
-- Name: takeout_movements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.takeout_movements (
    id integer NOT NULL,
    takeout_item_id integer NOT NULL,
    action text NOT NULL,
    quantity integer NOT NULL,
    unit text NOT NULL,
    raw_stock_item_id integer,
    raw_kilos double precision DEFAULT 0 NOT NULL,
    cooked_kilos double precision,
    actor_id text NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT takeout_movements_action_check CHECK ((action = ANY (ARRAY['PREPARE'::text, 'SERVE'::text, 'ADJUSTMENT'::text]))),
    CONSTRAINT takeout_movements_cooked_kilos_check CHECK (((cooked_kilos > (0)::double precision) AND (cooked_kilos <= (1000000)::double precision))),
    CONSTRAINT takeout_movements_quantity_check CHECK ((quantity <> 0))
);


--
-- Name: takeout_movements_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.takeout_movements_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: takeout_movements_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.takeout_movements_id_seq OWNED BY public.takeout_movements.id;


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id text NOT NULL,
    name text NOT NULL,
    role text NOT NULL,
    station text NOT NULL,
    CONSTRAINT users_role_check CHECK ((role = ANY (ARRAY['OWNER'::text, 'MANAGER'::text, 'ACCOUNTANT'::text, 'KITCHEN'::text, 'WAITER'::text, 'ONLINE_MARKETING'::text])))
);


--
-- Name: alerts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.alerts ALTER COLUMN id SET DEFAULT nextval('public.alerts_id_seq'::regclass);


--
-- Name: approvals id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approvals ALTER COLUMN id SET DEFAULT nextval('public.approvals_id_seq'::regclass);


--
-- Name: audit_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log ALTER COLUMN id SET DEFAULT nextval('public.audit_log_id_seq'::regclass);


--
-- Name: batches id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches ALTER COLUMN id SET DEFAULT nextval('public.batches_id_seq'::regclass);


--
-- Name: bookings id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings ALTER COLUMN id SET DEFAULT nextval('public.bookings_id_seq'::regclass);


--
-- Name: custody_receipts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custody_receipts ALTER COLUMN id SET DEFAULT nextval('public.custody_receipts_id_seq'::regclass);


--
-- Name: deliveries id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliveries ALTER COLUMN id SET DEFAULT nextval('public.deliveries_id_seq'::regclass);


--
-- Name: delivery_items id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_items ALTER COLUMN id SET DEFAULT nextval('public.delivery_items_id_seq'::regclass);


--
-- Name: dining_tables id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dining_tables ALTER COLUMN id SET DEFAULT nextval('public.dining_tables_id_seq'::regclass);


--
-- Name: eod_report_revisions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_report_revisions ALTER COLUMN id SET DEFAULT nextval('public.eod_report_revisions_id_seq'::regclass);


--
-- Name: eod_reports id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_reports ALTER COLUMN id SET DEFAULT nextval('public.eod_reports_id_seq'::regclass);


--
-- Name: eod_review_events id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_review_events ALTER COLUMN id SET DEFAULT nextval('public.eod_review_events_id_seq'::regclass);


--
-- Name: eod_spoilage_entries id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_spoilage_entries ALTER COLUMN id SET DEFAULT nextval('public.eod_spoilage_entries_id_seq'::regclass);


--
-- Name: hermes_purchase_orders id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hermes_purchase_orders ALTER COLUMN id SET DEFAULT nextval('public.hermes_purchase_orders_id_seq'::regclass);


--
-- Name: inventory_ledger id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_ledger ALTER COLUMN id SET DEFAULT nextval('public.inventory_ledger_id_seq'::regclass);


--
-- Name: item_price_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_price_history ALTER COLUMN id SET DEFAULT nextval('public.item_price_history_id_seq'::regclass);


--
-- Name: kitchen_handoff_reconciliations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kitchen_handoff_reconciliations ALTER COLUMN id SET DEFAULT nextval('public.kitchen_handoff_reconciliations_id_seq'::regclass);


--
-- Name: kitchen_supply_items id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kitchen_supply_items ALTER COLUMN id SET DEFAULT nextval('public.kitchen_supply_items_id_seq'::regclass);


--
-- Name: kitchen_supply_movements id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kitchen_supply_movements ALTER COLUMN id SET DEFAULT nextval('public.kitchen_supply_movements_id_seq'::regclass);


--
-- Name: payment_price_adjustments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_price_adjustments ALTER COLUMN id SET DEFAULT nextval('public.payment_price_adjustments_id_seq'::regclass);


--
-- Name: payments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments ALTER COLUMN id SET DEFAULT nextval('public.payments_id_seq'::regclass);


--
-- Name: people_accounts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.people_accounts ALTER COLUMN id SET DEFAULT nextval('public.people_accounts_id_seq'::regclass);


--
-- Name: purchase_items id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_items ALTER COLUMN id SET DEFAULT nextval('public.purchase_items_id_seq'::regclass);


--
-- Name: purchase_requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_requests ALTER COLUMN id SET DEFAULT nextval('public.purchase_requests_id_seq'::regclass);


--
-- Name: request_items id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_items ALTER COLUMN id SET DEFAULT nextval('public.request_items_id_seq'::regclass);


--
-- Name: requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requests ALTER COLUMN id SET DEFAULT nextval('public.requests_id_seq'::regclass);


--
-- Name: service_logs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_logs ALTER COLUMN id SET DEFAULT nextval('public.service_logs_id_seq'::regclass);


--
-- Name: stock_items id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_items ALTER COLUMN id SET DEFAULT nextval('public.stock_items_id_seq'::regclass);


--
-- Name: suppliers id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suppliers ALTER COLUMN id SET DEFAULT nextval('public.suppliers_id_seq'::regclass);


--
-- Name: table_bookings id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_bookings ALTER COLUMN id SET DEFAULT nextval('public.table_bookings_id_seq'::regclass);


--
-- Name: takeout_items id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.takeout_items ALTER COLUMN id SET DEFAULT nextval('public.takeout_items_id_seq'::regclass);


--
-- Name: takeout_movements id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.takeout_movements ALTER COLUMN id SET DEFAULT nextval('public.takeout_movements_id_seq'::regclass);


--
-- Data for Name: alerts; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.alerts (id, type, message, target_role, source_reference, status, created_at, acknowledged_by, acknowledged_at) FROM stdin;
1	PENDING APPROVAL	Purchase PR-20261015-C90718 is waiting for Manager approval.	MANAGER	PR-20261015-C90718	ACKNOWLEDGED	2026-10-16 03:03:43.739+08	manager-1	2026-10-18 09:27:44.221+08
2	PENDING APPROVAL	Payment PAY-20261015-2B5F33 is waiting for approval.	MANAGER	PAY-20261015-2B5F33	ACKNOWLEDGED	2026-10-16 03:03:43.758+08	manager-1	2026-10-18 08:54:36.996+08
3	PENDING APPROVAL	Purchase PR-20261015-8C5EAB is waiting for Manager approval.	MANAGER	PR-20261015-8C5EAB	ACKNOWLEDGED	2026-10-16 03:15:29.851+08	manager-1	2026-10-17 01:37:54.792+08
4	PENDING APPROVAL	Payment PAY-20261015-99C9F2 is waiting for approval.	MANAGER	PAY-20261015-99C9F2	ACKNOWLEDGED	2026-10-16 03:15:29.862+08	manager-1	2026-10-17 01:37:25.351+08
5	PENDING APPROVAL	Payment PAY-20261016-188D0A is waiting for approval.	MANAGER	PAY-20261016-188D0A	ACKNOWLEDGED	2026-10-17 01:37:00.301+08	manager-1	2026-10-17 01:37:11.971+08
6	REPLENISHMENT APPROVAL	Shrimp: tentative two-week request requires admin approval.	MANAGER	AUTO-RF-1794788944541-fd1383b3	OPEN	2026-11-16 08:29:04.513013+08	\N	\N
\.


--
-- Data for Name: approvals; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.approvals (id, invoice_id, requested_by, type, original_price, requested_price, quantity, status, reason, created_at, purchase_item_id, reviewed_by, reviewed_at) FROM stdin;
\.


--
-- Data for Name: audit_log; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.audit_log (id, actor_id, action, entity_type, entity_id, details_json, created_at) FROM stdin;
1	accountant-1	CUSTODY_ACKNOWLEDGED	custody_receipt	1	{"receiptNumber":"ACK-20261015-C4128F","sourceReference":"DR-20261015-5E1A2E","action":"DELIVERY_RECEIVED","kilos":4}	2026-10-16 02:47:32.098+08
2	accountant-1	DELIVERY_RECEIVED	delivery	1	{"reference":"DR-20261015-5E1A2E"}	2026-10-16 02:47:32.099+08
3	accountant-1	CUSTODY_ACKNOWLEDGED	custody_receipt	2	{"receiptNumber":"ACK-20261015-BEBD0E","sourceReference":"DR-20261015-E3B72D","action":"DELIVERY_RECEIVED","kilos":4}	2026-10-16 02:49:48.318+08
4	accountant-1	DELIVERY_RECEIVED	delivery	2	{"reference":"DR-20261015-E3B72D"}	2026-10-16 02:49:48.318+08
5	kitchen-1	REQUEST_CREATED	request	1	{"reference":"RF-20261015-FD2104"}	2026-10-16 02:49:48.33+08
6	accountant-1	CUSTODY_ACKNOWLEDGED	custody_receipt	3	{"receiptNumber":"ACK-20261015-506360","sourceReference":"DR-20261015-F34F99","action":"DELIVERY_RECEIVED","kilos":4}	2026-10-16 03:03:43.708+08
7	accountant-1	DELIVERY_RECEIVED	delivery	3	{"reference":"DR-20261015-F34F99"}	2026-10-16 03:03:43.708+08
8	kitchen-1	REQUEST_CREATED	request	2	{"reference":"RF-20261015-E1D0A8"}	2026-10-16 03:03:43.724+08
9	accountant-1	PURCHASE_REQUEST_CREATED	purchase_request	1	{"reference":"PR-20261015-C90718","totalEstimate":0}	2026-10-16 03:03:43.738+08
10	accountant-1	ALERT_CREATED	alert	1	{"type":"PENDING APPROVAL","message":"Purchase PR-20261015-C90718 is waiting for Manager approval."}	2026-10-16 03:03:43.739+08
11	manager-1	PURCHASE_APPROVE	purchase_request	1	{"reference":"PR-20261015-C90718"}	2026-10-16 03:03:43.746+08
12	manager-1	CUSTODY_ACKNOWLEDGED	custody_receipt	4	{"receiptNumber":"ACK-20261015-1CDDEB","sourceReference":"PR-20261015-C90718","action":"PURCHASE_APPROVED","kilos":0}	2026-10-16 03:03:43.75+08
13	accountant-1	PAYMENT_PREPARED	payment	1	{"reference":"PAY-20261015-2B5F33","amount":1050,"method":"GCASH"}	2026-10-16 03:03:43.757+08
14	accountant-1	ALERT_CREATED	alert	2	{"type":"PENDING APPROVAL","message":"Payment PAY-20261015-2B5F33 is waiting for approval."}	2026-10-16 03:03:43.76+08
15	manager-1	PAYMENT_APPROVED	payment	1	{"reference":"PAY-20261015-2B5F33"}	2026-10-16 03:03:43.765+08
16	accountant-1	PAYMENT_RELEASED	payment	1	{"reference":"PAY-20261015-2B5F33"}	2026-10-16 03:03:43.771+08
17	accountant-1	CUSTODY_ACKNOWLEDGED	custody_receipt	5	{"receiptNumber":"ACK-20261015-BF3B70","sourceReference":"PAY-20261015-2B5F33","action":"PAYMENT_RELEASED","kilos":0}	2026-10-16 03:03:43.774+08
18	accountant-1	CUSTODY_ACKNOWLEDGED	custody_receipt	6	{"receiptNumber":"ACK-20261015-AD484C","sourceReference":"DR-20261015-444B84","action":"DELIVERY_RECEIVED","kilos":4}	2026-10-16 03:15:29.836+08
19	accountant-1	DELIVERY_RECEIVED	delivery	4	{"reference":"DR-20261015-444B84"}	2026-10-16 03:15:29.836+08
20	kitchen-1	REQUEST_CREATED	request	3	{"reference":"RF-20261015-03F8D8"}	2026-10-16 03:15:29.844+08
21	accountant-1	PURCHASE_REQUEST_CREATED	purchase_request	2	{"reference":"PR-20261015-8C5EAB","totalEstimate":0}	2026-10-16 03:15:29.851+08
22	accountant-1	ALERT_CREATED	alert	3	{"type":"PENDING APPROVAL","message":"Purchase PR-20261015-8C5EAB is waiting for Manager approval."}	2026-10-16 03:15:29.851+08
23	manager-1	PURCHASE_APPROVE	purchase_request	2	{"reference":"PR-20261015-8C5EAB"}	2026-10-16 03:15:29.855+08
24	manager-1	CUSTODY_ACKNOWLEDGED	custody_receipt	7	{"receiptNumber":"ACK-20261015-694EAB","sourceReference":"PR-20261015-8C5EAB","action":"PURCHASE_APPROVED","kilos":0}	2026-10-16 03:15:29.857+08
25	accountant-1	PAYMENT_PREPARED	payment	2	{"reference":"PAY-20261015-99C9F2","amount":1050,"method":"GCASH"}	2026-10-16 03:15:29.861+08
26	accountant-1	ALERT_CREATED	alert	4	{"type":"PENDING APPROVAL","message":"Payment PAY-20261015-99C9F2 is waiting for approval."}	2026-10-16 03:15:29.863+08
27	manager-1	PAYMENT_APPROVED	payment	2	{"reference":"PAY-20261015-99C9F2"}	2026-10-16 03:15:29.867+08
28	accountant-1	PAYMENT_RELEASED	payment	2	{"reference":"PAY-20261015-99C9F2"}	2026-10-16 03:15:29.87+08
29	accountant-1	CUSTODY_ACKNOWLEDGED	custody_receipt	8	{"receiptNumber":"ACK-20261015-CF0756","sourceReference":"PAY-20261015-99C9F2","action":"PAYMENT_RELEASED","kilos":0}	2026-10-16 03:15:29.871+08
30	kitchen-1	REQUEST_CREATED	request	4	{"reference":"RF-20261016-C08997"}	2026-10-16 23:45:35.616+08
31	manager-1	REQUEST_APPROVE	request	4	{"reference":"RF-20261016-C08997"}	2026-10-17 00:16:52.803+08
32	manager-1	REQUEST_RESERVED	request	4	{"reference":"RF-20261016-C08997"}	2026-10-17 00:17:36.174+08
33	accountant-1	PAYMENT_PREPARED	payment	3	{"reference":"PAY-20261016-188D0A","amount":6969,"method":"BANK"}	2026-10-17 01:37:00.3+08
34	accountant-1	ALERT_CREATED	alert	5	{"type":"PENDING APPROVAL","message":"Payment PAY-20261016-188D0A is waiting for approval."}	2026-10-17 01:37:00.302+08
35	manager-1	ALERT_ACKNOWLEDGED	alert	5	{}	2026-10-17 01:37:11.971+08
36	manager-1	ALERT_ACKNOWLEDGED	alert	4	{}	2026-10-17 01:37:25.352+08
37	manager-1	ALERT_ACKNOWLEDGED	alert	3	{}	2026-10-17 01:37:54.792+08
38	kitchen-1	CUSTODY_ACKNOWLEDGED	custody_receipt	9	{"receiptNumber":"ACK-20261016-E01A53","sourceReference":"BATCH-20261016-80624A","action":"RAW_RELEASED_TO_COOK","kilos":2}	2026-10-17 02:51:45.397+08
39	kitchen-1	BATCH_CREATED	batch	1	{"reference":"BATCH-20261016-80624A"}	2026-10-17 02:51:45.397+08
40	manager-1	ALERT_ACKNOWLEDGED	alert	2	{}	2026-10-18 08:54:36.997+08
41	kitchen-1	CUSTODY_ACKNOWLEDGED	custody_receipt	10	{"receiptNumber":"ACK-20261018-DFE8C2","sourceReference":"SERVICE-1","action":"DISPLAY","kilos":1}	2026-10-18 09:27:22.161+08
42	kitchen-1	REQUEST_CREATED	request	5	{"reference":"RF-20261018-ADE929"}	2026-10-18 09:27:34.992+08
43	manager-1	ALERT_ACKNOWLEDGED	alert	1	{}	2026-10-18 09:27:44.221+08
44	kitchen-1	REQUEST_CREATED	request	6	{"reference":"RF-20261019-B36388"}	2026-10-19 13:48:07.725+08
45	kitchen-1	CUSTODY_ACKNOWLEDGED	custody_receipt	11	{"receiptNumber":"ACK-20261019-31611B","sourceReference":"BATCH-20261019-05C300","action":"RAW_RELEASED_TO_COOK","kilos":5}	2026-10-19 13:48:39.91+08
46	kitchen-1	BATCH_CREATED	batch	2	{"reference":"BATCH-20261019-05C300"}	2026-10-19 13:48:39.91+08
47	owner-1	INVENTORY_EDIT	stock_item	4	{"before":{"id":4,"name":"Humba Prepared","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":4},"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reorderPoint":5,"usualPrice":240,"reason":"detail change"}	2026-10-21 11:34:06.329+08
48	owner-1	INVENTORY_REORDERED	stock_item	3	{"direction":"up","ids":[1,3,2,4]}	2026-10-21 11:34:10.92+08
49	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"up","ids":[1,3,4,2]}	2026-10-21 11:34:13.3+08
50	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"up","ids":[1,4,3,2]}	2026-10-21 11:34:14.56+08
51	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"up","ids":[4,1,3,2]}	2026-10-21 11:34:15.944+08
52	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[1,4,3,2]}	2026-10-21 11:36:56.492+08
53	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[1,3,2,4]}	2026-10-21 11:36:58.002+08
54	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[4,1,3,2]}	2026-10-21 11:37:01.883+08
55	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:04.329+08
56	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:05.292+08
57	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:05.895+08
58	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:06.583+08
59	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:07.211+08
60	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:07.765+08
61	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:08.351+08
62	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:08.889+08
63	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:09.555+08
64	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:10.072+08
65	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:10.66+08
66	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:11.169+08
67	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:11.676+08
68	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:12.235+08
69	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:12.76+08
70	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:13.266+08
71	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:13.826+08
72	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:14.307+08
73	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:15.003+08
74	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:25.597+08
75	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:26.627+08
76	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:30.182+08
77	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:30.693+08
78	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:31.215+08
79	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:31.577+08
80	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:31.917+08
81	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:32.376+08
82	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:33.243+08
83	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:33.961+08
84	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:34.61+08
85	owner-1	INVENTORY_HIDE	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:35.392+08
86	owner-1	INVENTORY_SHOW	stock_item	4	{"name":"Humba men"}	2026-10-21 11:37:37.242+08
87	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[1,4,3,2]}	2026-10-21 11:39:19.103+08
88	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[1,3,4,2]}	2026-10-21 11:39:19.461+08
89	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[1,4,3,2]}	2026-10-21 11:39:23.558+08
90	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[4,1,3,2]}	2026-10-21 11:39:24.034+08
91	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[1,4,3,2]}	2026-10-21 11:39:24.448+08
92	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[1,3,4,2]}	2026-10-21 11:39:24.595+08
93	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[1,3,2,4]}	2026-10-21 11:39:24.743+08
94	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[1,3,4,2]}	2026-10-21 11:39:25.308+08
95	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[1,4,3,2]}	2026-10-21 11:39:25.429+08
96	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[4,1,3,2]}	2026-10-21 11:39:25.574+08
97	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[1,4,3,2]}	2026-10-21 11:39:28.187+08
98	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[1,3,4,2]}	2026-10-21 11:39:28.569+08
99	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[1,3,2,4]}	2026-10-21 11:39:28.749+08
100	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[1,3,4,2]}	2026-10-21 11:39:29.019+08
101	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[1,4,3,2]}	2026-10-21 11:39:29.158+08
102	owner-1	INVENTORY_REORDERED	stock_item	4	{"direction":"move","ids":[4,1,3,2]}	2026-10-21 11:39:29.304+08
103	owner-1	INVENTORY_ADD	stock_item	6	{"before":null,"name":"Champorado","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.041+08
104	owner-1	INVENTORY_ADD	stock_item	7	{"before":null,"name":"Chicharon Chicken Skin","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.068+08
105	owner-1	INVENTORY_ADD	stock_item	8	{"before":null,"name":"Corn Soup","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.075+08
106	owner-1	INVENTORY_ADD	stock_item	9	{"before":null,"name":"Fried Chicken","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.081+08
107	owner-1	INVENTORY_ADD	stock_item	10	{"before":null,"name":"Fried Kangkong","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.087+08
108	owner-1	INVENTORY_ADD	stock_item	11	{"before":null,"name":"Ginataang Kalabasa with Pork","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.092+08
109	owner-1	INVENTORY_ADD	stock_item	12	{"before":null,"name":"Ginataang Nangka","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.1+08
110	owner-1	INVENTORY_ADD	stock_item	13	{"before":null,"name":"Grilled Tuna Panga","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.11+08
111	owner-1	INVENTORY_ADD	stock_item	14	{"before":null,"name":"Gulaman with Papaya","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.117+08
112	owner-1	INVENTORY_ADD	stock_item	15	{"before":null,"name":"Guso Kinilaw","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.122+08
113	owner-1	INVENTORY_ADD	stock_item	16	{"before":null,"name":"Kamote Tops Kinilaw","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.127+08
114	owner-1	INVENTORY_ADD	stock_item	17	{"before":null,"name":"Native Biko","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.132+08
115	owner-1	INVENTORY_ADD	stock_item	18	{"before":null,"name":"Maja Blanca","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.137+08
116	owner-1	INVENTORY_ADD	stock_item	19	{"before":null,"name":"Monggo Soup","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.143+08
117	owner-1	INVENTORY_ADD	stock_item	20	{"before":null,"name":"Mongo Soup (1 Kilo)","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.148+08
118	owner-1	INVENTORY_ADD	stock_item	21	{"before":null,"name":"Pancit Guisado","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.155+08
119	owner-1	INVENTORY_ADD	stock_item	22	{"before":null,"name":"Pork Dinuguan","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.16+08
120	owner-1	INVENTORY_ADD	stock_item	23	{"before":null,"name":"Pork Humba","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.169+08
121	owner-1	INVENTORY_ADD	stock_item	24	{"before":null,"name":"Sinigang Bangus Belly","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.174+08
122	owner-1	INVENTORY_ADD	stock_item	25	{"before":null,"name":"Tahong Guisado","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}	2026-10-21 17:23:24.179+08
123	owner-1	INVENTORY_REMOVE	stock_item	4	{"name":"Humba men"}	2026-10-21 17:23:24.186+08
124	owner-1	INVENTORY_REMOVE	stock_item	6	{"name":"Champorado"}	2026-10-21 17:31:03.212+08
125	owner-1	INVENTORY_REMOVE	stock_item	7	{"name":"Chicharon Chicken Skin"}	2026-10-21 17:31:03.229+08
126	owner-1	INVENTORY_REMOVE	stock_item	8	{"name":"Corn Soup"}	2026-10-21 17:31:03.234+08
127	owner-1	INVENTORY_REMOVE	stock_item	9	{"name":"Fried Chicken"}	2026-10-21 17:31:03.24+08
128	owner-1	INVENTORY_REMOVE	stock_item	10	{"name":"Fried Kangkong"}	2026-10-21 17:31:03.246+08
129	owner-1	INVENTORY_REMOVE	stock_item	11	{"name":"Ginataang Kalabasa with Pork"}	2026-10-21 17:31:03.25+08
130	owner-1	INVENTORY_REMOVE	stock_item	12	{"name":"Ginataang Nangka"}	2026-10-21 17:31:03.256+08
131	owner-1	INVENTORY_REMOVE	stock_item	13	{"name":"Grilled Tuna Panga"}	2026-10-21 17:31:03.262+08
132	owner-1	INVENTORY_REMOVE	stock_item	14	{"name":"Gulaman with Papaya"}	2026-10-21 17:31:03.267+08
133	owner-1	INVENTORY_REMOVE	stock_item	15	{"name":"Guso Kinilaw"}	2026-10-21 17:31:03.271+08
134	owner-1	INVENTORY_REMOVE	stock_item	16	{"name":"Kamote Tops Kinilaw"}	2026-10-21 17:31:03.275+08
135	owner-1	INVENTORY_REMOVE	stock_item	17	{"name":"Native Biko"}	2026-10-21 17:31:03.28+08
136	owner-1	INVENTORY_REMOVE	stock_item	18	{"name":"Maja Blanca"}	2026-10-21 17:31:03.285+08
137	owner-1	INVENTORY_REMOVE	stock_item	19	{"name":"Monggo Soup"}	2026-10-21 17:31:03.291+08
138	owner-1	INVENTORY_REMOVE	stock_item	20	{"name":"Mongo Soup (1 Kilo)"}	2026-10-21 17:31:03.296+08
139	owner-1	INVENTORY_REMOVE	stock_item	21	{"name":"Pancit Guisado"}	2026-10-21 17:31:03.301+08
140	owner-1	INVENTORY_REMOVE	stock_item	22	{"name":"Pork Dinuguan"}	2026-10-21 17:31:03.306+08
141	owner-1	INVENTORY_REMOVE	stock_item	23	{"name":"Pork Humba"}	2026-10-21 17:31:03.311+08
142	owner-1	INVENTORY_REMOVE	stock_item	24	{"name":"Sinigang Bangus Belly"}	2026-10-21 17:31:03.316+08
143	owner-1	INVENTORY_REMOVE	stock_item	25	{"name":"Tahong Guisado"}	2026-10-21 17:31:03.322+08
144	owner-1	PERSON_ADDED	people_account	1	{"after":{"id":1,"userId":"USR-1","fullName":"Kael pogi","username":"kael123","role":"OWNER"},"passwordChanged":true}	2026-11-10 15:17:09.601+08
145	owner-1	PERSON_UPDATED	people_account	1	{"before":{"id":1,"userId":"USR-1","fullName":"Kael pogi","username":"kael123","role":"OWNER"},"after":{"id":1,"userId":"USR-1","fullName":"Kael pogi","username":"kael123","role":"MANAGER"},"passwordChanged":false}	2026-11-10 15:17:15.347+08
146	owner-1	REQUEST_DECLINE	request	6	{"reference":"RF-20261019-B36388"}	2026-11-11 18:48:42.876+08
147	owner-1	REQUEST_DECLINE	request	5	{"reference":"RF-20261018-ADE929"}	2026-11-11 18:48:43.034+08
148	owner-1	REQUEST_DECLINE	request	3	{"reference":"RF-20261015-03F8D8"}	2026-11-11 18:48:43.04+08
149	owner-1	REQUEST_DECLINE	request	2	{"reference":"RF-20261015-E1D0A8"}	2026-11-11 18:48:43.044+08
150	owner-1	REQUEST_DECLINE	request	1	{"reference":"RF-20261015-FD2104"}	2026-11-11 18:48:43.048+08
151	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	26	{"source":"Max-Main-Branch-3","name":"Chicken skin","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":125}	2026-11-15 16:01:40.439381+08
152	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	27	{"source":"Max-Main-Branch-3","name":"CLQ","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":145}	2026-11-15 16:01:40.446951+08
153	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	28	{"source":"Max-Main-Branch-3","name":"Pork adobo cut","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":230}	2026-11-15 16:01:40.447911+08
154	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	29	{"source":"Max-Main-Branch-3","name":"Bangus belly","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":230}	2026-11-15 16:01:40.449277+08
155	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	30	{"source":"Max-Main-Branch-3","name":"Crabs","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":285}	2026-11-15 16:01:40.450337+08
156	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	31	{"source":"Max-Main-Branch-3","name":"Crabs (Medium)","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":280}	2026-11-15 16:01:40.451221+08
157	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	32	{"source":"Max-Main-Branch-3","name":"Guso","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":55}	2026-11-15 16:01:40.45221+08
158	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	33	{"source":"Max-Main-Branch-3","name":"Litob","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":250}	2026-11-15 16:01:40.453061+08
159	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	34	{"source":"Max-Main-Branch-3","name":"Scallop whole","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":80}	2026-11-15 16:01:40.4539+08
160	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	1	{"source":"Max-Main-Branch-3","name":"Shrimp","unit":"kg","created":false,"previousUsualPrice":350,"previousCurrentPrice":350,"price":350}	2026-11-15 16:01:40.455025+08
161	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	35	{"source":"Max-Main-Branch-3","name":"Tahong (mussels)","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":120}	2026-11-15 16:01:40.456105+08
162	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	36	{"source":"Max-Main-Branch-3","name":"Talaba","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":52.5}	2026-11-15 16:01:40.457601+08
163	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	37	{"source":"Max-Main-Branch-3","name":"Tuna panga (Medium)","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":190}	2026-11-15 16:01:40.458629+08
164	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	38	{"source":"Max-Main-Branch-3","name":"Tuna panga (Small)","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":165}	2026-11-15 16:01:40.459788+08
165	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	39	{"source":"Max-Main-Branch-3","name":"Butter","unit":"pack","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":49.5}	2026-11-15 16:01:40.46077+08
166	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	40	{"source":"Max-Main-Branch-3","name":"Cheese","unit":"pack","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":148}	2026-11-15 16:01:40.462089+08
167	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	41	{"source":"Max-Main-Branch-3","name":"Gulaman (Green)","unit":"pc","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":18}	2026-11-15 16:01:40.463055+08
168	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	42	{"source":"Max-Main-Branch-3","name":"Gulaman (White)","unit":"pc","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":18}	2026-11-15 16:01:40.464201+08
169	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	43	{"source":"Max-Main-Branch-3","name":"Tanghon","unit":"pack","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":94.5}	2026-11-15 16:01:40.464957+08
170	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	44	{"source":"Max-Main-Branch-3","name":"Brown sugar","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":86.9}	2026-11-15 16:01:40.4659+08
171	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	45	{"source":"Max-Main-Branch-3","name":"White sugar","unit":"pack","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":40.2}	2026-11-15 16:01:40.466895+08
172	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	46	{"source":"Max-Main-Branch-3","name":"Condensed milk","unit":"can","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":41.3}	2026-11-15 16:01:40.468475+08
173	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	47	{"source":"Max-Main-Branch-3","name":"Evaporated milk","unit":"can","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":31}	2026-11-15 16:01:40.469333+08
174	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	48	{"source":"Max-Main-Branch-3","name":"Nestle iced tea","unit":"pc","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":19.3}	2026-11-15 16:01:40.470337+08
175	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	49	{"source":"Max-Main-Branch-3","name":"Whole kernel corn","unit":"can","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":41.2}	2026-11-15 16:01:40.471273+08
176	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	50	{"source":"Max-Main-Branch-3","name":"Ketchup","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":72.5}	2026-11-15 16:01:40.472484+08
177	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	51	{"source":"Max-Main-Branch-3","name":"Oyster sauce","unit":"bottle","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":385}	2026-11-15 16:01:40.473731+08
178	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	52	{"source":"Max-Main-Branch-3","name":"Soy sauce","unit":"gal","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":205}	2026-11-15 16:01:40.474568+08
179	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	53	{"source":"Max-Main-Branch-3","name":"Vinegar","unit":"gal","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":167}	2026-11-15 16:01:40.475618+08
180	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	54	{"source":"Max-Main-Branch-3","name":"Chicken cubes","unit":"box","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":72.3}	2026-11-15 16:01:40.47695+08
181	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	55	{"source":"Max-Main-Branch-3","name":"Ginisang mix","unit":"box","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":67.2}	2026-11-15 16:01:40.477776+08
182	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	56	{"source":"Max-Main-Branch-3","name":"Magic sarap","unit":"box","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":77.8}	2026-11-15 16:01:40.478534+08
183	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	57	{"source":"Max-Main-Branch-3","name":"Salt","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":21.5}	2026-11-15 16:01:40.479305+08
184	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	58	{"source":"Max-Main-Branch-3","name":"Vitsin","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":236}	2026-11-15 16:01:40.480679+08
185	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	59	{"source":"Max-Main-Branch-3","name":"Sesame oil","unit":"bottle","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":330}	2026-11-15 16:01:40.482018+08
186	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	60	{"source":"Max-Main-Branch-3","name":"Alcohol","unit":"gal","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":435}	2026-11-15 16:01:40.483104+08
187	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	61	{"source":"Max-Main-Branch-3","name":"Dish liquid","unit":"bottle","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":99.5}	2026-11-15 16:01:40.484178+08
188	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	62	{"source":"Max-Main-Branch-3","name":"Downy","unit":"pack","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":69.5}	2026-11-15 16:01:40.484972+08
189	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	63	{"source":"Max-Main-Branch-3","name":"Garbage bag","unit":"roll","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":124}	2026-11-15 16:01:40.485909+08
190	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	64	{"source":"Max-Main-Branch-3","name":"Gasul","unit":"kg","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":50}	2026-11-15 16:01:40.486849+08
191	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	65	{"source":"Max-Main-Branch-3","name":"Plastic bag (L)","unit":"pack","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":246}	2026-11-15 16:01:40.487952+08
192	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	66	{"source":"Max-Main-Branch-3","name":"Plastic gloves","unit":"pack","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":71.1}	2026-11-15 16:01:40.489061+08
193	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	67	{"source":"Max-Main-Branch-3","name":"Powder","unit":"pack","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":40.4}	2026-11-15 16:01:40.489892+08
194	owner-1	INGREDIENT_PRICE_IMPORTED	stock_item	68	{"source":"Max-Main-Branch-3","name":"Uling","unit":"sack","created":true,"previousUsualPrice":0,"previousCurrentPrice":0,"price":450}	2026-11-15 16:01:40.490636+08
195	owner-1	CUSTODY_ACKNOWLEDGED	custody_receipt	12	{"receiptNumber":"ACK-20261116-79746F","sourceReference":"BATCH-20261019-05C300","action":"CORRECTION","kilos":0}	2026-11-16 08:15:28.118+08
196	owner-1	CUSTODY_ACKNOWLEDGED	custody_receipt	13	{"receiptNumber":"ACK-20261116-224D4F","sourceReference":"BATCH-20261019-05C300","action":"CORRECTION","kilos":0}	2026-11-16 08:16:52.131+08
197	owner-1	CUSTODY_ACKNOWLEDGED	custody_receipt	14	{"receiptNumber":"ACK-20261116-DEA358","sourceReference":"SERVICE-1","action":"CORRECTION","kilos":0}	2026-11-16 08:16:58.301+08
198	owner-1	CUSTODY_ACKNOWLEDGED	custody_receipt	15	{"receiptNumber":"ACK-20261116-3CA6D1","sourceReference":"BATCH-20261016-80624A","action":"CORRECTION","kilos":0}	2026-11-16 08:18:11.381+08
199	kitchen-1	CUSTODY_ACKNOWLEDGED	custody_receipt	16	{"receiptNumber":"ACK-20261116-1BD56A","sourceReference":"BATCH-20261116-02BDF2","action":"RAW_RELEASED_TO_COOK","kilos":10}	2026-11-16 08:28:53.906+08
200	kitchen-1	BATCH_CREATED	batch	3	{"reference":"BATCH-20261116-02BDF2"}	2026-11-16 08:28:53.909+08
201	kitchen-1	CUSTODY_ACKNOWLEDGED	custody_receipt	17	{"receiptNumber":"ACK-20261116-B4036C","sourceReference":"BATCH-20261116-7ADD42","action":"RAW_RELEASED_TO_COOK","kilos":18}	2026-11-16 08:29:04.52+08
202	kitchen-1	BATCH_CREATED	batch	4	{"reference":"BATCH-20261116-7ADD42"}	2026-11-16 08:29:04.527+08
203	kitchen-1	REPLENISHMENT_PROPOSED	request	7	{"days":30,"bufferDays":14,"consumed":28,"averageDaily":0.9333333333333333,"target":13.066666666666666,"available":2,"onOrder":6,"suggested":6}	2026-11-16 08:29:04.549+08
204	accountant-1	BOOKING_PAYMENT_CONFIRMED	table_booking	2	{"reference":"TB-AD34F926-7FEA-4A9D-8D1F-4264F49EE85F"}	2026-11-16 11:12:03.441+08
205	waiter-1	TABLE_BOOKING_SEATED	table_booking	2	{"reference":"TB-AD34F926-7FEA-4A9D-8D1F-4264F49EE85F"}	2026-11-16 11:20:16.884+08
206	accountant-1	BOOKING_PAYMENT_CONFIRMED	table_booking	4	{"reference":"TB-50B4A76E-D6E5-40E2-8352-E6311294E45C"}	2026-11-16 11:48:39.925+08
\.


--
-- Data for Name: batches; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.batches (id, reference, stock_item_id, raw_kilos, cooked_kilos, freezer_kilos, service, created_by, created_at, dish_id) FROM stdin;
1	BATCH-20261016-80624A	2	2	2	0	LUNCH	kitchen-1	2026-10-17 02:51:45.395+08	\N
2	BATCH-20261019-05C300	2	5	5	0	LUNCH	kitchen-1	2026-10-19 13:48:39.904+08	\N
3	BATCH-20261116-02BDF2	1	10	10	0	LUNCH	kitchen-1	2026-11-16 08:28:53.892+08	6
4	BATCH-20261116-7ADD42	1	18	18	0	LUNCH	kitchen-1	2026-11-16 08:29:04.517+08	6
\.


--
-- Data for Name: booking_sms; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.booking_sms (booking_id, phone, message, status, provider_id, created_at, sent_at) FROM stdin;
2	9560352983	Thank you Kail for booking November 16, 2026, Lunch at Tong Seafood Buffet. Your booking for 4 guests is confirmed: Table 2 (4 seats). Total: 4 seats. Reference: TB-AD34F926-7FEA-4A9D-8D1F-4264F49EE85F.	NOT_CONFIGURED	\N	2026-11-16 11:12:03.432022+08	\N
4	9560352983	Thank you yaoming for booking November 16, 2026, Lunch at 12:50 PM at Tong Seafood Buffet. Your booking for 10 guests is confirmed: Air-conditioned room · 15 guests (10 reserved seats of 15). Total: 10 seats. Reference: TB-50B4A76E-D6E5-40E2-8352-E6311294E45C.	SENDING	\N	2026-11-16 11:48:39.921861+08	\N
\.


--
-- Data for Name: bookings; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.bookings (id, reference, customer_name, headcount, service_date, discount, status, created_by, created_at) FROM stdin;
\.


--
-- Data for Name: custody_receipts; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.custody_receipts (id, receipt_number, source_type, source_reference, action, actor_id, actor_role, station, device_id, items_json, kilos, condition, photo_path, correction_of, created_at) FROM stdin;
1	ACK-20261015-C4128F	DELIVERY	DR-20261015-5E1A2E	DELIVERY_RECEIVED	accountant-1	ACCOUNTANT	Accountant PC	browser-station	[{"stockItemId":5,"orderedKilos":4,"acceptedKilos":4,"rejectedKilos":0}]	4	ACCEPTED	receipt.jpg	\N	2026-10-16 02:47:32.098+08
2	ACK-20261015-BEBD0E	DELIVERY	DR-20261015-E3B72D	DELIVERY_RECEIVED	accountant-1	ACCOUNTANT	Accountant PC	browser-station	[{"stockItemId":5,"orderedKilos":4,"acceptedKilos":4,"rejectedKilos":0}]	4	ACCEPTED	receipt.jpg	\N	2026-10-16 02:49:48.318+08
3	ACK-20261015-506360	DELIVERY	DR-20261015-F34F99	DELIVERY_RECEIVED	accountant-1	ACCOUNTANT	Accountant PC	browser-station	[{"stockItemId":5,"orderedKilos":4,"acceptedKilos":4,"rejectedKilos":0}]	4	ACCEPTED	receipt.jpg	\N	2026-10-16 03:03:43.708+08
4	ACK-20261015-1CDDEB	PURCHASE_REQUEST	PR-20261015-C90718	PURCHASE_APPROVED	manager-1	MANAGER	Manager PC	browser-station	[]	0	APPROVED	\N	\N	2026-10-16 03:03:43.748+08
5	ACK-20261015-BF3B70	PAYMENT	PAY-20261015-2B5F33	PAYMENT_RELEASED	accountant-1	ACCOUNTANT	Accountant PC	browser-station	[]	0	GCASH	\N	\N	2026-10-16 03:03:43.773+08
6	ACK-20261015-AD484C	DELIVERY	DR-20261015-444B84	DELIVERY_RECEIVED	accountant-1	ACCOUNTANT	Accountant PC	browser-station	[{"stockItemId":5,"orderedKilos":4,"acceptedKilos":4,"rejectedKilos":0}]	4	ACCEPTED	receipt.jpg	\N	2026-10-16 03:15:29.836+08
7	ACK-20261015-694EAB	PURCHASE_REQUEST	PR-20261015-8C5EAB	PURCHASE_APPROVED	manager-1	MANAGER	Manager PC	browser-station	[]	0	APPROVED	\N	\N	2026-10-16 03:15:29.856+08
8	ACK-20261015-CF0756	PAYMENT	PAY-20261015-99C9F2	PAYMENT_RELEASED	accountant-1	ACCOUNTANT	Accountant PC	browser-station	[]	0	GCASH	\N	\N	2026-10-16 03:15:29.871+08
9	ACK-20261016-E01A53	BATCH	BATCH-20261016-80624A	RAW_RELEASED_TO_COOK	kitchen-1	KITCHEN	Kitchen PC	e8fc2c3e-96b7-4314-9de6-bdf7e71171de	[{"stockItemId":2,"rawKilos":2,"cookedKilos":2,"freezerKilos":0}]	2	COOKING_STARTED	\N	\N	2026-10-17 02:51:45.397+08
10	ACK-20261018-DFE8C2	SERVICE_LOG	SERVICE-1	DISPLAY	kitchen-1	KITCHEN	Kitchen PC	e8fc2c3e-96b7-4314-9de6-bdf7e71171de	[{"stockItemId":2,"kilos":1}]	1	RECORDED	\N	\N	2026-10-18 09:27:22.16+08
11	ACK-20261019-31611B	BATCH	BATCH-20261019-05C300	RAW_RELEASED_TO_COOK	kitchen-1	KITCHEN	Kitchen PC	e8fc2c3e-96b7-4314-9de6-bdf7e71171de	[{"stockItemId":2,"rawKilos":5,"cookedKilos":5,"freezerKilos":0}]	5	COOKING_STARTED	\N	\N	2026-10-19 13:48:39.909+08
12	ACK-20261116-79746F	BATCH	BATCH-20261019-05C300	CORRECTION	owner-1	OWNER	Owner PC	e8fc2c3e-96b7-4314-9de6-bdf7e71171de	[]	0	sa	\N	11	2026-11-16 08:15:28.109+08
13	ACK-20261116-224D4F	BATCH	BATCH-20261019-05C300	CORRECTION	owner-1	OWNER	Owner PC	e8fc2c3e-96b7-4314-9de6-bdf7e71171de	[]	0	sa	\N	11	2026-11-16 08:16:52.13+08
14	ACK-20261116-DEA358	SERVICE_LOG	SERVICE-1	CORRECTION	owner-1	OWNER	Owner PC	e8fc2c3e-96b7-4314-9de6-bdf7e71171de	[]	0	sa	\N	10	2026-11-16 08:16:58.3+08
15	ACK-20261116-3CA6D1	BATCH	BATCH-20261016-80624A	CORRECTION	owner-1	OWNER	Owner PC	e8fc2c3e-96b7-4314-9de6-bdf7e71171de	[]	0	sa	\N	9	2026-11-16 08:18:11.379+08
16	ACK-20261116-1BD56A	BATCH	BATCH-20261116-02BDF2	RAW_RELEASED_TO_COOK	kitchen-1	KITCHEN	Kitchen PC	eed6695f-f5a3-4c33-9700-e4f24a8bd5b5	[{"stockItemId":1,"dishId":6,"rawKilos":10,"cookedKilos":10,"freezerKilos":0}]	10	COOKING_STARTED	\N	\N	2026-11-16 08:28:53.905+08
17	ACK-20261116-B4036C	BATCH	BATCH-20261116-7ADD42	RAW_RELEASED_TO_COOK	kitchen-1	KITCHEN	Kitchen PC	eed6695f-f5a3-4c33-9700-e4f24a8bd5b5	[{"stockItemId":1,"dishId":6,"rawKilos":18,"cookedKilos":18,"freezerKilos":0}]	18	COOKING_STARTED	\N	\N	2026-11-16 08:29:04.519+08
\.


--
-- Data for Name: deliveries; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.deliveries (id, reference, purchase_request_id, supplier_name, status, eta, receipt_photo, notes, received_by, quality_confirmed_by, created_at, received_at) FROM stdin;
1	DR-20261015-5E1A2E	\N	Pasil Seafood Market	RECEIVED	\N	receipt.jpg	\N	accountant-1	\N	2026-10-16 02:47:32.096+08	\N
2	DR-20261015-E3B72D	\N	Pasil Seafood Market	RECEIVED	\N	receipt.jpg	\N	accountant-1	\N	2026-10-16 02:49:48.318+08	\N
3	DR-20261015-F34F99	\N	Pasil Seafood Market	RECEIVED	\N	receipt.jpg	\N	accountant-1	\N	2026-10-16 03:03:43.707+08	\N
4	DR-20261015-444B84	\N	Pasil Seafood Market	RECEIVED	\N	receipt.jpg	\N	accountant-1	\N	2026-10-16 03:15:29.835+08	\N
\.


--
-- Data for Name: delivery_items; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.delivery_items (id, delivery_id, stock_item_id, ordered_kilos, accepted_kilos, rejected_kilos, condition) FROM stdin;
1	1	5	4	4	0	ACCEPTED
2	2	5	4	4	0	ACCEPTED
3	3	5	4	4	0	ACCEPTED
4	4	5	4	4	0	ACCEPTED
\.


--
-- Data for Name: dining_tables; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.dining_tables (id, name, capacity, kind) FROM stdin;
1	Long table 1	8	LONG
2	Table 1	4	STANDARD
3	Long table 2	8	LONG
4	Table 2	4	STANDARD
5	Long table 3	8	LONG
6	Table 3	4	STANDARD
7	Long table 4	8	LONG
8	Table 4	4	STANDARD
9	Long table 5	8	LONG
10	Table 5	4	STANDARD
11	Long table 6	8	LONG
12	Table 6	4	STANDARD
13	Air-conditioned room · 15 guests	15	ROOM
14	Air-conditioned room · 25 guests	25	ROOM
\.


--
-- Data for Name: dish_ingredient_links; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.dish_ingredient_links (dish_id, ingredient_id) FROM stdin;
9	27
9	26
7	26
8	49
15	32
24	29
25	35
\.


--
-- Data for Name: eod_report_revisions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.eod_report_revisions (id, eod_report_id, revision_number, legacy_baseline, report_snapshot, spoilage_snapshot, stock_snapshot, actor_id, captured_at) FROM stdin;
\.


--
-- Data for Name: eod_reports; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.eod_reports (id, reference, submitted_by, role, report_date, service, payload, status, reviewer_id, reviewer_note, created_at, reviewed_at, updated_at) FROM stdin;
\.


--
-- Data for Name: eod_review_events; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.eod_review_events (id, eod_report_id, revision_id, action, reviewer_id, note, created_at) FROM stdin;
\.


--
-- Data for Name: eod_spoilage_entries; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.eod_spoilage_entries (id, eod_report_id, service_log_id, stock_item_id, kilos, reason, created_by, created_at) FROM stdin;
\.


--
-- Data for Name: hermes_purchase_orders; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.hermes_purchase_orders (id, purchase_request_id, status, payload, created_at, sent_at) FROM stdin;
\.


--
-- Data for Name: inventory_ledger; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.inventory_ledger (id, stock_item_id, action, kilos, reference, actor_id, created_at) FROM stdin;
1	5	RECEIPT_ACCEPTED	4	DR-20261015-5E1A2E	accountant-1	2026-10-16 02:47:32.097+08
2	5	RECEIPT_ACCEPTED	4	DR-20261015-E3B72D	accountant-1	2026-10-16 02:49:48.318+08
3	5	RECEIPT_ACCEPTED	4	DR-20261015-F34F99	accountant-1	2026-10-16 03:03:43.707+08
4	5	RECEIPT_ACCEPTED	4	DR-20261015-444B84	accountant-1	2026-10-16 03:15:29.836+08
\.


--
-- Data for Name: inventory_preferences; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.inventory_preferences (stock_item_id, visible, removed, sort_order) FROM stdin;
6	1	0	1
7	1	0	2
8	1	0	3
9	1	0	4
10	1	0	5
11	1	0	6
12	1	0	7
13	1	0	8
14	1	0	9
15	1	0	10
16	1	0	11
17	1	0	12
18	1	0	13
19	1	0	14
20	1	0	15
21	1	0	16
22	1	0	17
23	1	0	18
24	1	0	19
25	1	0	20
4	1	1	1
1	1	0	2
3	1	0	3
2	1	0	4
\.


--
-- Data for Name: item_price_history; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.item_price_history (id, stock_item_id, price, effective_date, source, delivery_id, changed_by, note, created_at) FROM stdin;
1	26	125	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.43686+08
2	27	145	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.446731+08
3	28	230	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.447722+08
4	29	230	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.449034+08
5	30	285	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.450149+08
6	31	280	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.451048+08
7	32	55	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.452041+08
8	33	250	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.452921+08
9	34	80	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.453763+08
10	1	350	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.454765+08
11	35	120	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.455937+08
12	36	52.5	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.457348+08
13	37	190	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.458456+08
14	38	165	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.459601+08
15	39	49.5	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.46063+08
16	40	148	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.461908+08
17	41	18	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.462908+08
18	42	18	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.464059+08
19	43	94.5	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.46483+08
20	44	86.9	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.465698+08
21	45	40.2	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.466744+08
22	46	41.3	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.468234+08
23	47	31	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.469201+08
24	48	19.3	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.470172+08
25	49	41.2	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.471128+08
26	50	72.5	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.472303+08
27	51	385	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.473547+08
28	52	205	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.47442+08
29	53	167	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.47542+08
30	54	72.3	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.476766+08
31	55	67.2	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.477644+08
32	56	77.8	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.4784+08
33	57	21.5	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.479172+08
34	58	236	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.480256+08
35	59	330	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.481812+08
36	60	435	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.482891+08
37	61	99.5	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.484025+08
38	62	69.5	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.484837+08
39	63	124	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.485751+08
40	64	50	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.48668+08
41	65	246	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.48777+08
42	66	71.1	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.488836+08
43	67	40.4	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.489759+08
44	68	450	2026-11-15	MANUAL	\N	owner-1	Max-Main-Branch-3 ingredient price import	2026-11-15 16:01:40.490508+08
\.


--
-- Data for Name: kitchen_handoff_reconciliations; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.kitchen_handoff_reconciliations (id, report_date, service, stock_item_id, released_kilos, received_kilos, discrepancy_kilos, trigger_receipt_id, created_at) FROM stdin;
\.


--
-- Data for Name: kitchen_supply_items; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.kitchen_supply_items (id, name, category, unit, usual_price, reorder_point, storeroom_on_hand, kitchen_on_hand, created_at) FROM stdin;
1	Alcohol	OTHER	gal	435.00	0.000	0.000	0.000	2026-11-16 03:02:31.008996+08
2	Dish liquid	CLEANING	bottle	99.50	0.000	0.000	0.000	2026-11-16 03:02:31.014753+08
3	Downy	CLEANING	pack	69.50	0.000	0.000	0.000	2026-11-16 03:02:31.015621+08
4	Garbage bag	PACKAGING	roll	124.00	0.000	0.000	0.000	2026-11-16 03:02:31.016416+08
5	Gasul	FUEL	kg	50.00	0.000	0.000	0.000	2026-11-16 03:02:31.017317+08
6	Plastic bag (L)	PACKAGING	pack	246.00	0.000	0.000	0.000	2026-11-16 03:02:31.018209+08
7	Plastic gloves	PACKAGING	pack	71.10	0.000	0.000	0.000	2026-11-16 03:02:31.019012+08
8	Plastic bag (M)	PACKAGING	unit	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.01979+08
9	Powder	OTHER	pack	40.40	0.000	0.000	0.000	2026-11-16 03:02:31.020416+08
10	Zonrox	CLEANING	unit	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.02101+08
11	Uling	FUEL	sack	450.00	0.000	0.000	0.000	2026-11-16 03:02:31.02164+08
12	All-purpose cream (Nestle cream)	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.022281+08
13	B.B. twin pack	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.022971+08
14	Boiled eggs	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.023646+08
15	Eggs	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.024186+08
16	All-purpose flour	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.024677+08
17	Baking powder	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.02524+08
18	Banana blossoms (dried)	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.025872+08
19	Bread crumbs	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.026542+08
20	Chicharon	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.027124+08
21	Cornstarch	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.027634+08
22	Crispy fry	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.028352+08
23	Glutinous rice	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.029039+08
24	Mongo beans	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.029745+08
25	Pancit canton	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.030416+08
26	Peanut	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.031102+08
27	Pilit	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.031704+08
28	Kinugay	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.032299+08
29	Vanilla	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.032961+08
30	Coco mama	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.033572+08
31	Coconut	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.03419+08
32	Coconut cream	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.034952+08
33	Coconut milk	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.035514+08
34	Cream style corn	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.03606+08
35	Pineapple juice / softdrink	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.036776+08
36	BBQ powder	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.037735+08
37	Coconut vinegar	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.038483+08
38	Fish sauce	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.039146+08
39	Garlic mayo dip	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.039834+08
40	Patis	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.040476+08
41	Spicy vinegar dip	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.041008+08
42	Tausi	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.042244+08
43	Tomato paste	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.042801+08
44	Tomato sauce	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.043374+08
45	Bay leaves	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.044822+08
46	Black pepper	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.045307+08
47	Cheese powder	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.045771+08
48	Chicken powder	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.046548+08
49	Food coloring	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.047218+08
50	Garlic powder	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.04788+08
51	Paprika	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.048613+08
52	Sinigang mix	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.049275+08
53	White pepper	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.049915+08
54	Cooking oil	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.051108+08
55	Chicken stock	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.051857+08
56	Pork stock	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.052586+08
57	Seafood stock	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.053328+08
58	Butter	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.054017+08
59	Cheese	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.054579+08
60	Gulaman (Green)	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.055198+08
61	Gulaman (White)	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.055809+08
62	Tanghon	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.05681+08
63	Brown sugar	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.057429+08
64	White sugar	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.058298+08
65	Condensed milk	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.059051+08
66	Evaporated milk	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.059677+08
67	Nestle iced tea	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.060371+08
68	Whole kernel corn	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.061063+08
69	Ketchup	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.061623+08
70	Oyster sauce	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.062123+08
71	Soy sauce	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.063144+08
72	Vinegar	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.063717+08
73	Chicken cubes	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.064337+08
74	Ginisang mix	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.064858+08
75	Magic sarap	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.065372+08
76	Salt	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.06595+08
77	Vitsin	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.066571+08
78	Sesame oil	OTHER	unit*	0.00	0.000	0.000	0.000	2026-11-16 03:02:31.067136+08
\.


--
-- Data for Name: kitchen_supply_movements; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.kitchen_supply_movements (id, supply_item_id, action, quantity, unit, storeroom_delta, kitchen_delta, actor_id, note, batch_reference, created_at) FROM stdin;
\.


--
-- Data for Name: payment_invoice_reads; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.payment_invoice_reads (user_id, purchase_request_id, is_read, read_at) FROM stdin;
\.


--
-- Data for Name: payment_price_adjustments; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.payment_price_adjustments (id, payment_id, purchase_request_id, purchase_item_id, original_price, actual_paid_price, reason_for_change, actor_id, created_at) FROM stdin;
\.


--
-- Data for Name: payments; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.payments (id, reference, purchase_request_id, amount, method, status, prepared_by, approved_by, released_by, proof_photo, created_at, approved_at, released_at, payment_purpose, due_date, paid_amount) FROM stdin;
1	PAY-20261015-2B5F33	1	1050	GCASH	RELEASED	accountant-1	manager-1	accountant-1	\N	2026-10-16 03:03:43.755+08	2026-10-16 03:03:43.763+08	2026-10-16 03:03:43.77+08	LEGACY	\N	1050
2	PAY-20261015-99C9F2	2	1050	GCASH	RELEASED	accountant-1	manager-1	accountant-1	\N	2026-10-16 03:15:29.86+08	2026-10-16 03:15:29.866+08	2026-10-16 03:15:29.869+08	LEGACY	\N	1050
3	PAY-20261016-188D0A	2	6969	BANK	PENDING_APPROVAL	accountant-1	\N	\N	567861	2026-10-17 01:37:00.296+08	\N	\N	LEGACY	\N	0
\.


--
-- Data for Name: people_accounts; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.people_accounts (id, full_name, username, role, created_by, created_at, updated_at, password_hash) FROM stdin;
1	Kael pogi	kael123	MANAGER	owner-1	2026-11-10 15:17:09.59+08	2026-11-10 15:17:15.314+08	scrypt$e15b9335d8ea01429eb3abb681c3f3bd$caf537fc83bfa6d300ee24968c9e3366fcd2b7591057358c8482ed0524cf6375174fe43b9c7c58a3a53a3d2606e942e8ae0d3d1f4eba5c26ae9787b655513ba9
\.


--
-- Data for Name: purchase_invoice_items; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.purchase_invoice_items (purchase_request_id, stock_item_id, unit, quantity, estimated_unit_price, actual_unit_price) FROM stdin;
\.


--
-- Data for Name: purchase_invoices; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.purchase_invoices (purchase_request_id, reference, amount, due_date, file, filename, recorded_by, updated_at, invoice_date, adjustment, invoice_time) FROM stdin;
\.


--
-- Data for Name: purchase_items; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.purchase_items (id, purchase_request_id, stock_item_id, kilos, estimated_price, draft_price, draft_reason) FROM stdin;
1	1	1	3	0	\N	\N
2	2	1	3	0	\N	\N
\.


--
-- Data for Name: purchase_requests; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.purchase_requests (id, reference, request_id, supplier_id, status, total_estimate, prepared_by, approved_by, created_at, approved_at, due_date, invoice_description) FROM stdin;
1	PR-20261015-C90718	\N	1	APPROVED	0	accountant-1	manager-1	2026-10-16 03:03:43.738+08	2026-10-16 03:03:43.745+08	\N	
2	PR-20261015-8C5EAB	\N	1	APPROVED	0	accountant-1	manager-1	2026-10-16 03:15:29.851+08	2026-10-16 03:15:29.854+08	\N	
\.


--
-- Data for Name: request_items; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.request_items (id, request_id, stock_item_id, kilos, unit_price, description, unit) FROM stdin;
1	1	1	2	\N		\N
2	2	1	2	\N		\N
3	3	1	2	\N		\N
4	4	2	10	\N		\N
5	5	2	20	\N		\N
6	6	1	12	\N		\N
7	7	1	6	350.00	Shrimp	kg
\.


--
-- Data for Name: requests; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.requests (id, reference, service, requested_by, approved_by, status, notes, created_at, approved_at, received_by, received_at, replenishment_stock_item_id, forecast_basis) FROM stdin;
4	RF-20261016-C08997	LUNCH	kitchen-1	manager-1	PENDING_FULFILLMENT	\N	2026-10-16 23:45:35.615+08	2026-10-17 00:16:52.803+08	\N	\N	\N	\N
6	RF-20261019-B36388	LUNCH	kitchen-1	\N	DECLINED	\N	2026-10-19 13:48:07.722+08	\N	\N	\N	\N	\N
5	RF-20261018-ADE929	LUNCH	kitchen-1	\N	DECLINED	\N	2026-10-18 09:27:34.99+08	\N	\N	\N	\N	\N
3	RF-20261015-03F8D8	DINNER	kitchen-1	\N	DECLINED	\N	2026-10-16 03:15:29.844+08	\N	\N	\N	\N	\N
2	RF-20261015-E1D0A8	DINNER	kitchen-1	\N	DECLINED	\N	2026-10-16 03:03:43.724+08	\N	\N	\N	\N	\N
1	RF-20261015-FD2104	DINNER	kitchen-1	\N	DECLINED	\N	2026-10-16 02:49:48.33+08	\N	\N	\N	\N	\N
7	AUTO-RF-1794788944541-fd1383b3	REPLENISHMENT	kitchen-1	\N	DRAFT	Automatic two-week replenishment proposal. Admin approval required.	2026-11-16 08:29:04.513013+08	\N	\N	\N	1	{"days": 30, "target": 13.066666666666666, "onOrder": 6, "consumed": 28, "available": 2, "suggested": 6, "bufferDays": 14, "averageDaily": 0.9333333333333333}
\.


--
-- Data for Name: reversals; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.reversals (receipt_id, created_at) FROM stdin;
\.


--
-- Data for Name: reversible_entries; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.reversible_entries (receipt_id, source_type, source_reference) FROM stdin;
9	BATCH	BATCH-20261016-80624A
10	SERVICE_LOG	SERVICE-1
11	BATCH	BATCH-20261019-05C300
16	BATCH	BATCH-20261116-02BDF2
17	BATCH	BATCH-20261116-7ADD42
\.


--
-- Data for Name: saved_submissions; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.saved_submissions (key, fingerprint, status, response) FROM stdin;
4bd4923f-a4a2-475c-99c7-c3d9b2e1c5fc	["kitchen-1","/api/requests",{"service":"LUNCH","notes":"","items":[{"stockItemId":2,"kilos":10}],"deviceId":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de"}]	201	{"request":{"id":4,"reference":"RF-20261016-C08997","service":"LUNCH","requested_by":"kitchen-1","approved_by":null,"status":"DRAFT","notes":null,"created_at":"2026-10-16T15:45:35.615Z","approved_at":null,"received_by":null,"received_at":null}}
fb7e6984-f17c-43d4-8876-bb7e68b7962d	["manager-1","/api/requests/4/approve",{}]	200	{"request":{"id":4,"reference":"RF-20261016-C08997","service":"LUNCH","requested_by":"kitchen-1","approved_by":"manager-1","status":"APPROVED","notes":null,"created_at":"2026-10-16T15:45:35.615Z","approved_at":"2026-10-16T16:16:52.803Z","received_by":null,"received_at":null}}
d46c1cec-0f86-4ae8-b92f-3a303d7e3568	["manager-1","/api/requests/4/reserve",{}]	200	{"request":{"id":4,"reference":"RF-20261016-C08997","service":"LUNCH","requested_by":"kitchen-1","approved_by":"manager-1","status":"PENDING_FULFILLMENT","notes":null,"created_at":"2026-10-16T15:45:35.615Z","approved_at":"2026-10-16T16:16:52.803Z","received_by":null,"received_at":null}}
ee1ae22f-6692-4d6a-9f36-c61d5c19fafd	["manager-1","/api/alerts/5/acknowledge",{}]	200	{"ok":true}
4e69ad10-03cc-426c-95bb-4b922cf964e6	["manager-1","/api/alerts/4/acknowledge",{}]	200	{"ok":true}
61d54bce-d66c-47cf-80cb-6422b3d7e23e	["manager-1","/api/alerts/3/acknowledge",{}]	200	{"ok":true}
53feb129-7d8d-4b0d-bfc4-00f6e548798f	["kitchen-1","/api/batches",{"stockItemId":2,"rawKilos":2,"cookedKilos":2,"freezerKilos":0,"service":"LUNCH","deviceId":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de"}]	201	{"batch":{"id":1,"reference":"BATCH-20261016-80624A","stock_item_id":2,"raw_kilos":2,"cooked_kilos":2,"freezer_kilos":0,"service":"LUNCH","created_by":"kitchen-1","created_at":"2026-10-16T18:51:45.395Z"},"receipt":{"id":9,"receipt_number":"ACK-20261016-E01A53","source_type":"BATCH","source_reference":"BATCH-20261016-80624A","action":"RAW_RELEASED_TO_COOK","actor_id":"kitchen-1","actor_role":"KITCHEN","station":"Kitchen PC","device_id":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de","items_json":"[{\\"stockItemId\\":2,\\"rawKilos\\":2,\\"cookedKilos\\":2,\\"freezerKilos\\":0}]","kilos":2,"condition":"COOKING_STARTED","photo_path":null,"correction_of":null,"created_at":"2026-10-16T18:51:45.397Z"}}
b8bb0fa9-76f5-4799-a687-3343d1dd5c9b	["manager-1","/api/alerts/2/acknowledge",{}]	200	{"ok":true}
edbadde7-34cf-466a-96e4-6d5d64018d83	["kitchen-1","/api/service-logs",{"kind":"DISPLAY","stockItemId":2,"kilos":1,"service":"LUNCH","decision":"","reason":"","deviceId":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de"}]	201	{"log":{"id":1},"receipt":{"id":10,"receipt_number":"ACK-20261018-DFE8C2","source_type":"SERVICE_LOG","source_reference":"SERVICE-1","action":"DISPLAY","actor_id":"kitchen-1","actor_role":"KITCHEN","station":"Kitchen PC","device_id":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de","items_json":"[{\\"stockItemId\\":2,\\"kilos\\":1}]","kilos":1,"condition":"RECORDED","photo_path":null,"correction_of":null,"created_at":"2026-10-18T01:27:22.160Z"}}
bc75d6ef-78c7-47e2-b41f-62d3b2d9d8e2	["kitchen-1","/api/requests",{"service":"LUNCH","notes":"","items":[{"stockItemId":2,"kilos":20}],"deviceId":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de"}]	201	{"request":{"id":5,"reference":"RF-20261018-ADE929","service":"LUNCH","requested_by":"kitchen-1","approved_by":null,"status":"DRAFT","notes":null,"created_at":"2026-10-18T01:27:34.990Z","approved_at":null,"received_by":null,"received_at":null}}
e0311b7e-df2f-4c3a-a1ed-56fa09bdb78c	["manager-1","/api/alerts/1/acknowledge",{}]	200	{"ok":true}
2406d82d-44f6-4023-ac41-da8df0819f94	["kitchen-1","/api/requests",{"service":"LUNCH","notes":"","items":[{"stockItemId":1,"kilos":12}],"deviceId":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de"}]	201	{"request":{"id":6,"reference":"RF-20261019-B36388","service":"LUNCH","requested_by":"kitchen-1","approved_by":null,"status":"DRAFT","notes":null,"created_at":"2026-10-19T05:48:07.722Z","approved_at":null,"received_by":null,"received_at":null}}
1625ccc8-8b94-4bcb-9fdf-93557ef08069	["kitchen-1","/api/batches",{"stockItemId":2,"rawKilos":5,"cookedKilos":5,"freezerKilos":0,"service":"LUNCH","deviceId":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de"}]	201	{"batch":{"id":2,"reference":"BATCH-20261019-05C300","stock_item_id":2,"raw_kilos":5,"cooked_kilos":5,"freezer_kilos":0,"service":"LUNCH","created_by":"kitchen-1","created_at":"2026-10-19T05:48:39.904Z"},"receipt":{"id":11,"receipt_number":"ACK-20261019-31611B","source_type":"BATCH","source_reference":"BATCH-20261019-05C300","action":"RAW_RELEASED_TO_COOK","actor_id":"kitchen-1","actor_role":"KITCHEN","station":"Kitchen PC","device_id":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de","items_json":"[{\\"stockItemId\\":2,\\"rawKilos\\":5,\\"cookedKilos\\":5,\\"freezerKilos\\":0}]","kilos":5,"condition":"COOKING_STARTED","photo_path":null,"correction_of":null,"created_at":"2026-10-19T05:48:39.909Z"}}
69dd72c2-75df-4e88-b914-9e52f9de8f36	["owner-1","/api/inventory/manage",{"id":"4","name":"Humba men","category":"raw food","unit":"kg","onHand":"18","reorderPoint":"5","usualPrice":"240","reason":"detail change","action":"edit","expectedOnHand":18}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":4}}
6be1e35f-1ff6-4fb5-8555-7f730e1c4ae8	["owner-1","/api/inventory/manage",{"action":"up","id":3}]	200	{"item":{"id":3,"name":"Vegetables","category":"raw food","unit":"kg","onHand":25,"reserved":0,"freezer":0,"reorderPoint":8,"usualPrice":120,"recentPrice":120,"visible":1,"removed":0,"sortOrder":2}}
a86787af-ed6d-45cc-8ff2-e699d5247add	["owner-1","/api/inventory/manage",{"action":"up","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":3}}
b90711ea-8c21-41e0-929a-918fdab91ddd	["owner-1","/api/inventory/manage",{"action":"up","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":2}}
06d82d04-7ea7-4f9c-8d2d-250f76f9441e	["owner-1","/api/inventory/manage",{"action":"up","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
fae2a18f-07ce-4755-be18-2ca4f74196da	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":1,"position":"after"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":2}}
2d9236e3-0477-4463-ab7b-0752391c0411	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":2,"position":"after"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":4}}
48cf659c-3563-4872-8275-3bbeeb875b0c	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":1,"position":"before"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
ac3d7db9-f4ec-4c2e-ae25-083ee8644771	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
6fc4ec7d-9378-4049-a8ee-f0742d8e6518	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
28df787e-ab0f-47d1-8b00-ee056c7d5a57	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
28fcbc29-c750-4ab5-9346-dc389d1c8b72	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
5284c27f-23a6-4b9f-95d9-a1294370b2a1	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
3613c961-d80d-4398-b787-d739f7897966	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
78f9ca19-41ce-43e6-9dca-3ed80ec73144	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
bca0cb86-add7-4b92-9e50-1edce83d2cc0	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
bccb1dcb-c967-41ff-995b-1906bf16b09d	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
0550b4d0-af9f-4cdc-b354-2025d7ceb937	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
ce51564d-3d48-4008-8070-69677526a4d5	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
d6570fb6-e819-4e89-9c99-841977a8f431	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
4bc7eb0b-2d90-415a-8b5f-780a30a0b37c	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
5c4f0017-0cba-4b2f-8b9e-3a0e2d4860cd	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
099b073d-45fd-4efc-b4df-ad11df494458	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
74ce7ca3-81fb-4ae4-bbb6-acdae6baa64e	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
846161f6-ce1c-4c8b-9c8b-d6304ae448a6	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
ee5b5f3b-b2e5-4f1e-875f-7e08682dd8af	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
faa03705-22b1-4859-a84d-cd849fb2bd62	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
b4867adb-e625-4e4e-9a2d-58569a6e30df	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
5e7061e4-8e13-4fd2-badb-4d7638246e25	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
5576d6eb-e25a-4fd2-8f25-e8c9aefa3669	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
367017eb-7afb-4956-9ca9-5aa66920d9db	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
31be48dd-fa1c-4a18-995d-58c38e1e25e6	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
c2ec97b4-c856-4da5-b862-604dabd060e5	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
783271d5-1b22-4da2-89b9-18aa04a2579e	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
a666afc0-aa82-4b98-a58d-b24795ff3eed	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
63c25019-4642-4868-9f44-01e88e0891c5	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
e77f6aff-1e5b-423b-a3b5-5b97df0e77c6	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
193948c2-a03c-48d4-beb4-522f76b037a9	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
52d46c19-55df-4925-9f83-db7dde483e1f	["owner-1","/api/inventory/manage",{"action":"hide","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":0,"removed":0,"sortOrder":1}}
86320319-7171-40f6-8743-35a4ad56cf0a	["owner-1","/api/inventory/manage",{"action":"show","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
40e8e0b3-916d-4c92-bbce-8c9b3fae7901	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":1,"position":"after"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":2}}
c65bb4a5-1435-40e5-9ed3-4b6d211000b8	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":3,"position":"after"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":3}}
f074bb78-c236-4afc-98b9-672994a36bdf	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":3,"position":"before"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":2}}
708d7a1f-ae0a-4d03-8a0b-fc40fd536f30	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":1,"position":"before"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
3aaf8fcf-8d2a-4e8d-a864-023a78d76c48	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":1,"position":"after"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":2}}
fedc3eaf-37b7-4035-923d-e802caf7c6d9	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":3,"position":"after"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":3}}
67a9ab99-a13a-4dc6-9774-ae2fd367471a	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":2,"position":"after"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":4}}
8cc6a306-7cac-4065-b56f-64d218b3c65b	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":2,"position":"before"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":3}}
28ecf5be-09b4-4501-b5c3-c96fdeecd0da	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":3,"position":"before"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":2}}
7d39bf1e-8d8a-4670-8ca2-5c30793b1be4	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":1,"position":"before"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
4d25cc7c-009f-48e6-9150-dc5630b31f5f	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":1,"position":"after"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":2}}
48c8a47e-edbd-4739-86fc-6a21ca45fa1b	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":3,"position":"after"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":3}}
feecb446-684e-4fc3-bdaf-c65da0c63687	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":2,"position":"after"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":4}}
8fa1f6b1-abba-4592-9194-90ae6f77eee7	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":2,"position":"before"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":3}}
128c07b8-8809-4b63-ab48-4bcab8de5c73	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":3,"position":"before"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":2}}
ae1d1bcc-3adc-4b15-b5d0-56196995d17b	["owner-1","/api/inventory/manage",{"action":"move","id":4,"targetId":1,"position":"before"}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":0,"sortOrder":1}}
food-menu-20261021-add-0	["owner-1","/api/inventory/manage",{"action":"add","name":"Champorado","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":6,"name":"Champorado","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":5}}
food-menu-20261021-add-1	["owner-1","/api/inventory/manage",{"action":"add","name":"Chicharon Chicken Skin","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":7,"name":"Chicharon Chicken Skin","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":6}}
food-menu-20261021-add-2	["owner-1","/api/inventory/manage",{"action":"add","name":"Corn Soup","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":8,"name":"Corn Soup","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":7}}
food-menu-20261021-add-3	["owner-1","/api/inventory/manage",{"action":"add","name":"Fried Chicken","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":9,"name":"Fried Chicken","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":8}}
food-menu-20261021-add-4	["owner-1","/api/inventory/manage",{"action":"add","name":"Fried Kangkong","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":10,"name":"Fried Kangkong","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":9}}
food-menu-20261021-add-5	["owner-1","/api/inventory/manage",{"action":"add","name":"Ginataang Kalabasa with Pork","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":11,"name":"Ginataang Kalabasa with Pork","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":10}}
food-menu-20261021-add-6	["owner-1","/api/inventory/manage",{"action":"add","name":"Ginataang Nangka","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":12,"name":"Ginataang Nangka","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":11}}
food-menu-20261021-add-7	["owner-1","/api/inventory/manage",{"action":"add","name":"Grilled Tuna Panga","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":13,"name":"Grilled Tuna Panga","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":12}}
food-menu-20261021-add-8	["owner-1","/api/inventory/manage",{"action":"add","name":"Gulaman with Papaya","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":14,"name":"Gulaman with Papaya","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":13}}
food-menu-20261021-add-9	["owner-1","/api/inventory/manage",{"action":"add","name":"Guso Kinilaw","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":15,"name":"Guso Kinilaw","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":14}}
food-menu-20261021-add-10	["owner-1","/api/inventory/manage",{"action":"add","name":"Kamote Tops Kinilaw","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":16,"name":"Kamote Tops Kinilaw","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":15}}
food-menu-20261021-add-11	["owner-1","/api/inventory/manage",{"action":"add","name":"Native Biko","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":17,"name":"Native Biko","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":16}}
food-menu-20261021-add-12	["owner-1","/api/inventory/manage",{"action":"add","name":"Maja Blanca","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":18,"name":"Maja Blanca","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":17}}
food-menu-20261021-add-13	["owner-1","/api/inventory/manage",{"action":"add","name":"Monggo Soup","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":19,"name":"Monggo Soup","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":18}}
food-menu-20261021-add-14	["owner-1","/api/inventory/manage",{"action":"add","name":"Mongo Soup (1 Kilo)","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":20,"name":"Mongo Soup (1 Kilo)","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":19}}
food-menu-20261021-add-15	["owner-1","/api/inventory/manage",{"action":"add","name":"Pancit Guisado","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":21,"name":"Pancit Guisado","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":20}}
food-menu-20261021-add-16	["owner-1","/api/inventory/manage",{"action":"add","name":"Pork Dinuguan","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":22,"name":"Pork Dinuguan","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":21}}
food-menu-20261021-add-17	["owner-1","/api/inventory/manage",{"action":"add","name":"Pork Humba","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":23,"name":"Pork Humba","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":22}}
food-menu-20261021-add-18	["owner-1","/api/inventory/manage",{"action":"add","name":"Sinigang Bangus Belly","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":24,"name":"Sinigang Bangus Belly","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":23}}
food-menu-20261021-add-19	["owner-1","/api/inventory/manage",{"action":"add","name":"Tahong Guisado","category":"raw food","unit":"kg","onHand":0,"reorderPoint":0,"usualPrice":0,"reason":""}]	200	{"item":{"id":25,"name":"Tahong Guisado","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":0,"sortOrder":24}}
food-menu-20261021-retire-old-dish	["owner-1","/api/inventory/manage",{"action":"remove","id":4}]	200	{"item":{"id":4,"name":"Humba men","category":"raw food","unit":"kg","onHand":18,"reserved":0,"freezer":12,"reorderPoint":5,"usualPrice":240,"recentPrice":240,"visible":1,"removed":1,"sortOrder":1}}
menu-raw-correction-20261021-6	["owner-1","/api/inventory/manage",{"action":"remove","id":6}]	200	{"item":{"id":6,"name":"Champorado","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":5}}
menu-raw-correction-20261021-7	["owner-1","/api/inventory/manage",{"action":"remove","id":7}]	200	{"item":{"id":7,"name":"Chicharon Chicken Skin","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":6}}
menu-raw-correction-20261021-8	["owner-1","/api/inventory/manage",{"action":"remove","id":8}]	200	{"item":{"id":8,"name":"Corn Soup","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":7}}
menu-raw-correction-20261021-9	["owner-1","/api/inventory/manage",{"action":"remove","id":9}]	200	{"item":{"id":9,"name":"Fried Chicken","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":8}}
menu-raw-correction-20261021-10	["owner-1","/api/inventory/manage",{"action":"remove","id":10}]	200	{"item":{"id":10,"name":"Fried Kangkong","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":9}}
menu-raw-correction-20261021-11	["owner-1","/api/inventory/manage",{"action":"remove","id":11}]	200	{"item":{"id":11,"name":"Ginataang Kalabasa with Pork","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":10}}
menu-raw-correction-20261021-12	["owner-1","/api/inventory/manage",{"action":"remove","id":12}]	200	{"item":{"id":12,"name":"Ginataang Nangka","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":11}}
menu-raw-correction-20261021-13	["owner-1","/api/inventory/manage",{"action":"remove","id":13}]	200	{"item":{"id":13,"name":"Grilled Tuna Panga","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":12}}
menu-raw-correction-20261021-14	["owner-1","/api/inventory/manage",{"action":"remove","id":14}]	200	{"item":{"id":14,"name":"Gulaman with Papaya","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":13}}
menu-raw-correction-20261021-15	["owner-1","/api/inventory/manage",{"action":"remove","id":15}]	200	{"item":{"id":15,"name":"Guso Kinilaw","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":14}}
menu-raw-correction-20261021-16	["owner-1","/api/inventory/manage",{"action":"remove","id":16}]	200	{"item":{"id":16,"name":"Kamote Tops Kinilaw","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":15}}
menu-raw-correction-20261021-17	["owner-1","/api/inventory/manage",{"action":"remove","id":17}]	200	{"item":{"id":17,"name":"Native Biko","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":16}}
menu-raw-correction-20261021-18	["owner-1","/api/inventory/manage",{"action":"remove","id":18}]	200	{"item":{"id":18,"name":"Maja Blanca","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":17}}
menu-raw-correction-20261021-19	["owner-1","/api/inventory/manage",{"action":"remove","id":19}]	200	{"item":{"id":19,"name":"Monggo Soup","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":18}}
menu-raw-correction-20261021-20	["owner-1","/api/inventory/manage",{"action":"remove","id":20}]	200	{"item":{"id":20,"name":"Mongo Soup (1 Kilo)","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":19}}
menu-raw-correction-20261021-21	["owner-1","/api/inventory/manage",{"action":"remove","id":21}]	200	{"item":{"id":21,"name":"Pancit Guisado","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":20}}
menu-raw-correction-20261021-22	["owner-1","/api/inventory/manage",{"action":"remove","id":22}]	200	{"item":{"id":22,"name":"Pork Dinuguan","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":21}}
menu-raw-correction-20261021-23	["owner-1","/api/inventory/manage",{"action":"remove","id":23}]	200	{"item":{"id":23,"name":"Pork Humba","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":22}}
menu-raw-correction-20261021-24	["owner-1","/api/inventory/manage",{"action":"remove","id":24}]	200	{"item":{"id":24,"name":"Sinigang Bangus Belly","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":23}}
menu-raw-correction-20261021-25	["owner-1","/api/inventory/manage",{"action":"remove","id":25}]	200	{"item":{"id":25,"name":"Tahong Guisado","category":"raw food","unit":"kg","onHand":0,"reserved":0,"freezer":0,"reorderPoint":0,"usualPrice":0,"recentPrice":0,"visible":1,"removed":1,"sortOrder":24}}
70f9bf3f-cdb3-40bb-9546-23e4aff4813e	d199e378d226cf21fa2a9f65e7927f16940e46043eaabb256140919a79baf167	201	{"person":{"id":1,"userId":"USR-1","fullName":"Kael pogi","username":"kael123","role":"OWNER"}}
4b3fadde-5f6d-4809-9465-13117f004f17	b13faf61186a6bf5ed21776c696ef452c4aac27e1efc958f9ef6917b45668236	200	{"person":{"id":1,"userId":"USR-1","fullName":"Kael pogi","username":"kael123","role":"MANAGER"}}
f2350214-d404-407d-9163-88988aea9328	["owner-1","/api/requests/6/decline",{}]	200	{"request":{"id":6,"reference":"RF-20261019-B36388","service":"LUNCH","requested_by":"kitchen-1","approved_by":null,"status":"DECLINED","notes":null,"created_at":"2026-10-19T05:48:07.722Z","approved_at":null,"received_by":null,"received_at":null}}
b971a34e-5321-47fa-8978-ea33d8cef1cd	["owner-1","/api/requests/5/decline",{}]	200	{"request":{"id":5,"reference":"RF-20261018-ADE929","service":"LUNCH","requested_by":"kitchen-1","approved_by":null,"status":"DECLINED","notes":null,"created_at":"2026-10-18T01:27:34.990Z","approved_at":null,"received_by":null,"received_at":null}}
e5a69be9-f52b-40db-9570-b96f7ec0c1f2	["owner-1","/api/requests/3/decline",{}]	200	{"request":{"id":3,"reference":"RF-20261015-03F8D8","service":"DINNER","requested_by":"kitchen-1","approved_by":null,"status":"DECLINED","notes":null,"created_at":"2026-10-15T19:15:29.844Z","approved_at":null,"received_by":null,"received_at":null}}
a7c52e15-9d42-401e-8bfa-10d096b327e3	["owner-1","/api/requests/2/decline",{}]	200	{"request":{"id":2,"reference":"RF-20261015-E1D0A8","service":"DINNER","requested_by":"kitchen-1","approved_by":null,"status":"DECLINED","notes":null,"created_at":"2026-10-15T19:03:43.724Z","approved_at":null,"received_by":null,"received_at":null}}
507a95b1-ae5c-46e8-bc15-f16adc604856	["owner-1","/api/requests/1/decline",{}]	200	{"request":{"id":1,"reference":"RF-20261015-FD2104","service":"DINNER","requested_by":"kitchen-1","approved_by":null,"status":"DECLINED","notes":null,"created_at":"2026-10-15T18:49:48.330Z","approved_at":null,"received_by":null,"received_at":null}}
55f711d4-490d-4136-a425-e93803682fa3	["owner-1","/api/custody/11/correct",{"condition":"sa","deviceId":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de"}]	201	{"receipt":{"id":12,"receipt_number":"ACK-20261116-79746F","source_type":"BATCH","source_reference":"BATCH-20261019-05C300","action":"CORRECTION","actor_id":"owner-1","actor_role":"OWNER","station":"Owner PC","device_id":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de","items_json":"[]","kilos":0,"condition":"sa","photo_path":null,"correction_of":11,"created_at":"2026-11-16T00:15:28.109Z"}}
f5111883-45c7-40c9-a134-74a4b452b7f3	["owner-1","/api/custody/11/correct",{"condition":"sa","deviceId":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de"}]	201	{"receipt":{"id":13,"receipt_number":"ACK-20261116-224D4F","source_type":"BATCH","source_reference":"BATCH-20261019-05C300","action":"CORRECTION","actor_id":"owner-1","actor_role":"OWNER","station":"Owner PC","device_id":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de","items_json":"[]","kilos":0,"condition":"sa","photo_path":null,"correction_of":11,"created_at":"2026-11-16T00:16:52.130Z"}}
e1860bc4-915a-4c2d-bdc8-896a04e1595c	["owner-1","/api/custody/10/correct",{"condition":"sa","deviceId":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de"}]	201	{"receipt":{"id":14,"receipt_number":"ACK-20261116-DEA358","source_type":"SERVICE_LOG","source_reference":"SERVICE-1","action":"CORRECTION","actor_id":"owner-1","actor_role":"OWNER","station":"Owner PC","device_id":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de","items_json":"[]","kilos":0,"condition":"sa","photo_path":null,"correction_of":10,"created_at":"2026-11-16T00:16:58.300Z"}}
ace826f9-3fd7-4a40-9ba5-352ac0ad8e42	["owner-1","/api/custody/9/correct",{"condition":"sa","deviceId":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de"}]	201	{"receipt":{"id":15,"receipt_number":"ACK-20261116-3CA6D1","source_type":"BATCH","source_reference":"BATCH-20261016-80624A","action":"CORRECTION","actor_id":"owner-1","actor_role":"OWNER","station":"Owner PC","device_id":"e8fc2c3e-96b7-4314-9de6-bdf7e71171de","items_json":"[]","kilos":0,"condition":"sa","photo_path":null,"correction_of":9,"created_at":"2026-11-16T00:18:11.379Z"}}
30dad2d0-788e-4c24-bd1a-d4ae6fbfd253	["kitchen-1","/api/batches",{"stockItemId":1,"dishId":6,"rawKilos":10,"cookedKilos":10,"freezerKilos":0,"service":"LUNCH","deviceId":"eed6695f-f5a3-4c33-9700-e4f24a8bd5b5"}]	201	{"batch":{"id":3,"reference":"BATCH-20261116-02BDF2","stock_item_id":1,"raw_kilos":10,"cooked_kilos":10,"freezer_kilos":0,"service":"LUNCH","created_by":"kitchen-1","created_at":"2026-11-16T00:28:53.892Z","dish_id":6},"receipt":{"id":16,"receipt_number":"ACK-20261116-1BD56A","source_type":"BATCH","source_reference":"BATCH-20261116-02BDF2","action":"RAW_RELEASED_TO_COOK","actor_id":"kitchen-1","actor_role":"KITCHEN","station":"Kitchen PC","device_id":"eed6695f-f5a3-4c33-9700-e4f24a8bd5b5","items_json":"[{\\"stockItemId\\":1,\\"dishId\\":6,\\"rawKilos\\":10,\\"cookedKilos\\":10,\\"freezerKilos\\":0}]","kilos":10,"condition":"COOKING_STARTED","photo_path":null,"correction_of":null,"created_at":"2026-11-16T00:28:53.905Z"}}
f255f6a6-70cc-4e43-a39e-d0a33c1c6753	["kitchen-1","/api/batches",{"stockItemId":1,"dishId":6,"rawKilos":18,"cookedKilos":18,"freezerKilos":0,"service":"LUNCH","deviceId":"eed6695f-f5a3-4c33-9700-e4f24a8bd5b5"}]	201	{"batch":{"id":4,"reference":"BATCH-20261116-7ADD42","stock_item_id":1,"raw_kilos":18,"cooked_kilos":18,"freezer_kilos":0,"service":"LUNCH","created_by":"kitchen-1","created_at":"2026-11-16T00:29:04.517Z","dish_id":6},"receipt":{"id":17,"receipt_number":"ACK-20261116-B4036C","source_type":"BATCH","source_reference":"BATCH-20261116-7ADD42","action":"RAW_RELEASED_TO_COOK","actor_id":"kitchen-1","actor_role":"KITCHEN","station":"Kitchen PC","device_id":"eed6695f-f5a3-4c33-9700-e4f24a8bd5b5","items_json":"[{\\"stockItemId\\":1,\\"dishId\\":6,\\"rawKilos\\":18,\\"cookedKilos\\":18,\\"freezerKilos\\":0}]","kilos":18,"condition":"COOKING_STARTED","photo_path":null,"correction_of":null,"created_at":"2026-11-16T00:29:04.519Z"}}
\.


--
-- Data for Name: service_logs; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.service_logs (id, kind, stock_item_id, kilos, service, decision, reason, actor_id, created_at, batch_id) FROM stdin;
1	DISPLAY	2	1	LUNCH	\N	\N	kitchen-1	2026-10-18 09:27:22.147+08	\N
\.


--
-- Data for Name: settings; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.settings (key, value) FROM stdin;
purchase_limit	5000
discount_limit	10
cutoff_time	20:00
approval_wait_minutes	30
escalation_minutes	30
prepared_menu_v1	installed
dish_ingredient_links_v1	installed
\.


--
-- Data for Name: stock_items; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.stock_items (id, name, category, unit, on_hand, reserved, freezer, reorder_point, usual_price, item_type, current_price, price_updated_at) FROM stdin;
31	Crabs (Medium)	raw food	kg	0	0	0	0	280	RAW	280	2026-11-15 16:01:40.45092+08
32	Guso	raw food	kg	0	0	0	0	55	RAW	55	2026-11-15 16:01:40.451906+08
33	Litob	raw food	kg	0	0	0	0	250	RAW	250	2026-11-15 16:01:40.452788+08
6	Champorado	raw food	kg	0	0	0	0	0	DISH	0	\N
7	Chicharon Chicken Skin	raw food	kg	0	0	0	0	0	DISH	0	\N
8	Corn Soup	raw food	kg	0	0	0	0	0	DISH	0	\N
9	Fried Chicken	raw food	kg	0	0	0	0	0	DISH	0	\N
10	Fried Kangkong	raw food	kg	0	0	0	0	0	DISH	0	\N
11	Ginataang Kalabasa with Pork	raw food	kg	0	0	0	0	0	DISH	0	\N
12	Ginataang Nangka	raw food	kg	0	0	0	0	0	DISH	0	\N
13	Grilled Tuna Panga	raw food	kg	0	0	0	0	0	DISH	0	\N
14	Gulaman with Papaya	raw food	kg	0	0	0	0	0	DISH	0	\N
15	Guso Kinilaw	raw food	kg	0	0	0	0	0	DISH	0	\N
16	Kamote Tops Kinilaw	raw food	kg	0	0	0	0	0	DISH	0	\N
17	Native Biko	raw food	kg	0	0	0	0	0	DISH	0	\N
18	Maja Blanca	raw food	kg	0	0	0	0	0	DISH	0	\N
19	Monggo Soup	raw food	kg	0	0	0	0	0	DISH	0	\N
20	Mongo Soup (1 Kilo)	raw food	kg	0	0	0	0	0	DISH	0	\N
21	Pancit Guisado	raw food	kg	0	0	0	0	0	DISH	0	\N
22	Pork Dinuguan	raw food	kg	0	0	0	0	0	DISH	0	\N
23	Pork Humba	raw food	kg	0	0	0	0	0	DISH	0	\N
24	Sinigang Bangus Belly	raw food	kg	0	0	0	0	0	DISH	0	\N
25	Tahong Guisado	raw food	kg	0	0	0	0	0	DISH	0	\N
2	Fish	raw food	kg	15	10	0	8	280	RAW	280	\N
3	Vegetables	raw food	kg	25	0	0	8	120	RAW	120	\N
5	Ice	grocery (food & non-food)	kg	56	0	0	10	25	RAW	25	\N
4	Humba men	raw food	kg	18	0	12	5	240	DISH	240	\N
26	Chicken skin	raw food	kg	0	0	0	0	125	RAW	125	2026-11-15 16:01:40.436457+08
27	CLQ	raw food	kg	0	0	0	0	145	RAW	145	2026-11-15 16:01:40.446546+08
28	Pork adobo cut	raw food	kg	0	0	0	0	230	RAW	230	2026-11-15 16:01:40.447586+08
29	Bangus belly	raw food	kg	0	0	0	0	230	RAW	230	2026-11-15 16:01:40.448848+08
30	Crabs	raw food	kg	0	0	0	0	285	RAW	285	2026-11-15 16:01:40.450005+08
34	Scallop whole	raw food	kg	0	0	0	0	80	RAW	80	2026-11-15 16:01:40.453638+08
35	Tahong (mussels)	raw food	kg	0	0	0	0	120	RAW	120	2026-11-15 16:01:40.455791+08
36	Talaba	raw food	kg	0	0	0	0	52.5	RAW	52.5	2026-11-15 16:01:40.457114+08
37	Tuna panga (Medium)	raw food	kg	0	0	0	0	190	RAW	190	2026-11-15 16:01:40.458294+08
38	Tuna panga (Small)	raw food	kg	0	0	0	0	165	RAW	165	2026-11-15 16:01:40.459389+08
39	Butter	raw food	pack	0	0	0	0	49.5	RAW	49.5	2026-11-15 16:01:40.460504+08
40	Cheese	raw food	pack	0	0	0	0	148	RAW	148	2026-11-15 16:01:40.461716+08
41	Gulaman (Green)	raw food	pc	0	0	0	0	18	RAW	18	2026-11-15 16:01:40.462762+08
42	Gulaman (White)	raw food	pc	0	0	0	0	18	RAW	18	2026-11-15 16:01:40.463931+08
43	Tanghon	raw food	pack	0	0	0	0	94.5	RAW	94.5	2026-11-15 16:01:40.464716+08
44	Brown sugar	raw food	kg	0	0	0	0	86.9	RAW	86.9	2026-11-15 16:01:40.465499+08
45	White sugar	raw food	pack	0	0	0	0	40.2	RAW	40.2	2026-11-15 16:01:40.466609+08
46	Condensed milk	raw food	can	0	0	0	0	41.3	RAW	41.3	2026-11-15 16:01:40.467491+08
47	Evaporated milk	raw food	can	0	0	0	0	31	RAW	31	2026-11-15 16:01:40.469082+08
48	Nestle iced tea	raw food	pc	0	0	0	0	19.3	RAW	19.3	2026-11-15 16:01:40.470012+08
49	Whole kernel corn	raw food	can	0	0	0	0	41.2	RAW	41.2	2026-11-15 16:01:40.470996+08
50	Ketchup	raw food	kg	0	0	0	0	72.5	RAW	72.5	2026-11-15 16:01:40.472154+08
51	Oyster sauce	raw food	bottle	0	0	0	0	385	RAW	385	2026-11-15 16:01:40.473368+08
52	Soy sauce	raw food	gal	0	0	0	0	205	RAW	205	2026-11-15 16:01:40.474304+08
53	Vinegar	raw food	gal	0	0	0	0	167	RAW	167	2026-11-15 16:01:40.47523+08
54	Chicken cubes	raw food	box	0	0	0	0	72.3	RAW	72.3	2026-11-15 16:01:40.476575+08
55	Ginisang mix	raw food	box	0	0	0	0	67.2	RAW	67.2	2026-11-15 16:01:40.477524+08
56	Magic sarap	raw food	box	0	0	0	0	77.8	RAW	77.8	2026-11-15 16:01:40.47829+08
57	Salt	raw food	kg	0	0	0	0	21.5	RAW	21.5	2026-11-15 16:01:40.479058+08
58	Vitsin	raw food	kg	0	0	0	0	236	RAW	236	2026-11-15 16:01:40.480111+08
59	Sesame oil	raw food	bottle	0	0	0	0	330	RAW	330	2026-11-15 16:01:40.481535+08
60	Alcohol	grocery (food & non-food)	gal	0	0	0	0	435	RAW	435	2026-11-15 16:01:40.482712+08
61	Dish liquid	grocery (food & non-food)	bottle	0	0	0	0	99.5	RAW	99.5	2026-11-15 16:01:40.483897+08
62	Downy	grocery (food & non-food)	pack	0	0	0	0	69.5	RAW	69.5	2026-11-15 16:01:40.48472+08
63	Garbage bag	grocery (food & non-food)	roll	0	0	0	0	124	RAW	124	2026-11-15 16:01:40.485598+08
64	Gasul	grocery (food & non-food)	kg	0	0	0	0	50	RAW	50	2026-11-15 16:01:40.486498+08
65	Plastic bag (L)	grocery (food & non-food)	pack	0	0	0	0	246	RAW	246	2026-11-15 16:01:40.487569+08
66	Plastic gloves	grocery (food & non-food)	pack	0	0	0	0	71.1	RAW	71.1	2026-11-15 16:01:40.488698+08
67	Powder	grocery (food & non-food)	pack	0	0	0	0	40.4	RAW	40.4	2026-11-15 16:01:40.489639+08
68	Uling	grocery (food & non-food)	sack	0	0	0	0	450	RAW	450	2026-11-15 16:01:40.490399+08
1	Shrimp	raw food	kg	2	0	0	10	350	RAW	350	2026-11-15 16:01:40.454498+08
\.


--
-- Data for Name: suppliers; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.suppliers (id, name, source_type, active, bank_name, category, account_name, account_number, payment_instructions) FROM stdin;
1	Pasil Seafood Market	MARKET	1	\N	\N	\N	\N	\N
2	Carbon Vegetable Market	MARKET	1	\N	\N	\N	\N	\N
3	Main Grocery Supplier	SUPPLIER	1	\N	\N	\N	\N	\N
4	Backup Supplier	SUPPLIER	1	\N	\N	\N	\N	\N
\.


--
-- Data for Name: table_bookings; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.table_bookings (id, reference, table_id, service_date, service, customer_name, phone, guests, status, submission_key, fingerprint, created_at, updated_at, bundle_id, payment_state, hold_expires_at, payment_reference, payment_amount, payment_submitted_at, payment_reviewed_by, payment_reviewed_at, price_per_guest, booking_total, down_payment, arrival_time, reserved_seats) FROM stdin;
1	TB-FA413058-EDF8-4207-BBE6-10F5993573E6	2	2026-11-16	LUNCH	Kaleb	9560352983	1	BOOKED	b78a8e97a1a504084c877f7f7dfb95956c62	d1177dced57e9ef1257653fd66f941322cb7b4271c2112da453d15009e748e41	2026-11-16 11:02:53.442508+08	2026-11-16 11:02:53.442508+08	\N	NONE	\N	\N	\N	\N	\N	\N	549.00	549.00	0.00	\N	1
2	TB-AD34F926-7FEA-4A9D-8D1F-4264F49EE85F	4	2026-11-16	LUNCH	Kail	9560352983	4	SEATED	02896f691435997e5d99a0f3d67e6f0e5b44	049095f02a0036d01ebc4969392352d3d9471d3a6544d207490bc39e4b2f0fcf	2026-11-16 11:03:15.764743+08	2026-11-16 11:20:16.879867+08	\N	CONFIRMED	2026-11-16 11:33:15.764+08	123123123123123123123	1098.00	2026-11-16 11:11:12.765339+08	accountant-1	2026-11-16 11:12:03.432022+08	549.00	2196.00	1098.00	\N	4
3	TB-669FD04A-D523-488D-9E3E-8CE49EE30D1A	2	2026-11-16	LUNCH	Kaleb	9560352983	1	BOOKED	d6f6bb70a2510333775af72c7c923f2e54ef	4987bd6105f1f06b2db69c40d41ad3e7384149f785476194efac09e1d0120261	2026-11-16 11:42:15.589767+08	2026-11-16 11:42:15.589767+08	\N	NONE	\N	\N	\N	\N	\N	\N	549.00	549.00	0.00	17:30	1
4	TB-50B4A76E-D6E5-40E2-8352-E6311294E45C	13	2026-11-16	LUNCH	yaoming	9560352983	10	BOOKED	1bea4f9bfb9076c464de0b8739c2fab6473e	9c1833f91282e5e957b55c1e628a747876b3774f927179e057379f07071acdfd	2026-11-16 11:48:11.380275+08	2026-11-16 11:48:39.921861+08	\N	CONFIRMED	2026-11-16 12:18:11.38+08	12312312312312312	3000.00	2026-11-16 11:48:26.852675+08	accountant-1	2026-11-16 11:48:39.921861+08	549.00	5490.00	2745.00	12:50	10
\.


--
-- Data for Name: takeout_items; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.takeout_items (id, name, kind, unit, unit_price, on_hand, reorder_point, visible, removed, sort_order, created_at, updated_at) FROM stdin;
\.


--
-- Data for Name: takeout_movements; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.takeout_movements (id, takeout_item_id, action, quantity, unit, raw_stock_item_id, raw_kilos, cooked_kilos, actor_id, note, created_at) FROM stdin;
\.


--
-- Data for Name: users; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public.users (id, name, role, station) FROM stdin;
owner-1	Tong Owner	OWNER	Owner PC
manager-1	Operations Manager	MANAGER	Manager PC
accountant-1	Receiving Accountant	ACCOUNTANT	Accountant PC
kitchen-1	Kitchen Lead	KITCHEN	Kitchen PC
waiter-1	Service Waiter	WAITER	Waiter PC
marketing-1	Online Marketing	ONLINE_MARKETING	Online Marketing
\.


--
-- Name: alerts_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.alerts_id_seq', 6, true);


--
-- Name: approvals_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.approvals_id_seq', 1, false);


--
-- Name: audit_log_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.audit_log_id_seq', 206, true);


--
-- Name: batches_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.batches_id_seq', 4, true);


--
-- Name: bookings_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.bookings_id_seq', 1, false);


--
-- Name: custody_receipts_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.custody_receipts_id_seq', 17, true);


--
-- Name: deliveries_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.deliveries_id_seq', 4, true);


--
-- Name: delivery_items_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.delivery_items_id_seq', 4, true);


--
-- Name: dining_tables_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.dining_tables_id_seq', 168, true);


--
-- Name: eod_report_revisions_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.eod_report_revisions_id_seq', 1, false);


--
-- Name: eod_reports_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.eod_reports_id_seq', 1, false);


--
-- Name: eod_review_events_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.eod_review_events_id_seq', 1, false);


--
-- Name: eod_spoilage_entries_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.eod_spoilage_entries_id_seq', 1, false);


--
-- Name: hermes_purchase_orders_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.hermes_purchase_orders_id_seq', 1, false);


--
-- Name: inventory_ledger_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.inventory_ledger_id_seq', 4, true);


--
-- Name: item_price_history_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.item_price_history_id_seq', 44, true);


--
-- Name: kitchen_handoff_reconciliations_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.kitchen_handoff_reconciliations_id_seq', 1, false);


--
-- Name: kitchen_supply_items_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.kitchen_supply_items_id_seq', 1794, true);


--
-- Name: kitchen_supply_movements_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.kitchen_supply_movements_id_seq', 1, false);


--
-- Name: payment_price_adjustments_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.payment_price_adjustments_id_seq', 1, false);


--
-- Name: payments_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.payments_id_seq', 3, true);


--
-- Name: people_accounts_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.people_accounts_id_seq', 1, true);


--
-- Name: purchase_items_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.purchase_items_id_seq', 2, true);


--
-- Name: purchase_requests_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.purchase_requests_id_seq', 2, true);


--
-- Name: request_items_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.request_items_id_seq', 7, true);


--
-- Name: requests_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.requests_id_seq', 7, true);


--
-- Name: service_logs_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.service_logs_id_seq', 1, true);


--
-- Name: stock_items_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.stock_items_id_seq', 68, true);


--
-- Name: suppliers_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.suppliers_id_seq', 4, true);


--
-- Name: table_bookings_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.table_bookings_id_seq', 4, true);


--
-- Name: takeout_items_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.takeout_items_id_seq', 1, false);


--
-- Name: takeout_movements_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.takeout_movements_id_seq', 1, false);


--
-- Name: alerts alerts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.alerts
    ADD CONSTRAINT alerts_pkey PRIMARY KEY (id);


--
-- Name: approvals approvals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approvals
    ADD CONSTRAINT approvals_pkey PRIMARY KEY (id);


--
-- Name: audit_log audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);


--
-- Name: batches batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches
    ADD CONSTRAINT batches_pkey PRIMARY KEY (id);


--
-- Name: batches batches_reference_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches
    ADD CONSTRAINT batches_reference_key UNIQUE (reference);


--
-- Name: booking_sms booking_sms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_sms
    ADD CONSTRAINT booking_sms_pkey PRIMARY KEY (booking_id);


--
-- Name: bookings bookings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_pkey PRIMARY KEY (id);


--
-- Name: bookings bookings_reference_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_reference_key UNIQUE (reference);


--
-- Name: custody_receipts custody_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custody_receipts
    ADD CONSTRAINT custody_receipts_pkey PRIMARY KEY (id);


--
-- Name: custody_receipts custody_receipts_receipt_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custody_receipts
    ADD CONSTRAINT custody_receipts_receipt_number_key UNIQUE (receipt_number);


--
-- Name: deliveries deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliveries
    ADD CONSTRAINT deliveries_pkey PRIMARY KEY (id);


--
-- Name: deliveries deliveries_reference_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliveries
    ADD CONSTRAINT deliveries_reference_key UNIQUE (reference);


--
-- Name: delivery_items delivery_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_items
    ADD CONSTRAINT delivery_items_pkey PRIMARY KEY (id);


--
-- Name: dining_tables dining_tables_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dining_tables
    ADD CONSTRAINT dining_tables_name_key UNIQUE (name);


--
-- Name: dining_tables dining_tables_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dining_tables
    ADD CONSTRAINT dining_tables_pkey PRIMARY KEY (id);


--
-- Name: dish_ingredient_links dish_ingredient_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dish_ingredient_links
    ADD CONSTRAINT dish_ingredient_links_pkey PRIMARY KEY (dish_id, ingredient_id);


--
-- Name: eod_report_revisions eod_report_revisions_eod_report_id_revision_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_report_revisions
    ADD CONSTRAINT eod_report_revisions_eod_report_id_revision_number_key UNIQUE (eod_report_id, revision_number);


--
-- Name: eod_report_revisions eod_report_revisions_id_eod_report_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_report_revisions
    ADD CONSTRAINT eod_report_revisions_id_eod_report_id_key UNIQUE (id, eod_report_id);


--
-- Name: eod_report_revisions eod_report_revisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_report_revisions
    ADD CONSTRAINT eod_report_revisions_pkey PRIMARY KEY (id);


--
-- Name: eod_reports eod_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_reports
    ADD CONSTRAINT eod_reports_pkey PRIMARY KEY (id);


--
-- Name: eod_reports eod_reports_reference_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_reports
    ADD CONSTRAINT eod_reports_reference_key UNIQUE (reference);


--
-- Name: eod_reports eod_reports_submitted_by_role_report_date_service_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_reports
    ADD CONSTRAINT eod_reports_submitted_by_role_report_date_service_key UNIQUE (submitted_by, role, report_date, service);


--
-- Name: eod_review_events eod_review_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_review_events
    ADD CONSTRAINT eod_review_events_pkey PRIMARY KEY (id);


--
-- Name: eod_spoilage_entries eod_spoilage_entries_eod_report_id_service_log_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_spoilage_entries
    ADD CONSTRAINT eod_spoilage_entries_eod_report_id_service_log_id_key UNIQUE (eod_report_id, service_log_id);


--
-- Name: eod_spoilage_entries eod_spoilage_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_spoilage_entries
    ADD CONSTRAINT eod_spoilage_entries_pkey PRIMARY KEY (id);


--
-- Name: hermes_purchase_orders hermes_purchase_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hermes_purchase_orders
    ADD CONSTRAINT hermes_purchase_orders_pkey PRIMARY KEY (id);


--
-- Name: hermes_purchase_orders hermes_purchase_orders_purchase_request_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hermes_purchase_orders
    ADD CONSTRAINT hermes_purchase_orders_purchase_request_id_key UNIQUE (purchase_request_id);


--
-- Name: inventory_ledger inventory_ledger_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_ledger
    ADD CONSTRAINT inventory_ledger_pkey PRIMARY KEY (id);


--
-- Name: inventory_preferences inventory_preferences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_preferences
    ADD CONSTRAINT inventory_preferences_pkey PRIMARY KEY (stock_item_id);


--
-- Name: item_price_history item_price_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_price_history
    ADD CONSTRAINT item_price_history_pkey PRIMARY KEY (id);


--
-- Name: kitchen_handoff_reconciliations kitchen_handoff_reconciliations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kitchen_handoff_reconciliations
    ADD CONSTRAINT kitchen_handoff_reconciliations_pkey PRIMARY KEY (id);


--
-- Name: kitchen_supply_items kitchen_supply_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kitchen_supply_items
    ADD CONSTRAINT kitchen_supply_items_pkey PRIMARY KEY (id);


--
-- Name: kitchen_supply_movements kitchen_supply_movements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kitchen_supply_movements
    ADD CONSTRAINT kitchen_supply_movements_pkey PRIMARY KEY (id);


--
-- Name: payment_invoice_reads payment_invoice_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_invoice_reads
    ADD CONSTRAINT payment_invoice_reads_pkey PRIMARY KEY (user_id, purchase_request_id);


--
-- Name: payment_price_adjustments payment_price_adjustments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_price_adjustments
    ADD CONSTRAINT payment_price_adjustments_pkey PRIMARY KEY (id);


--
-- Name: payments payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);


--
-- Name: payments payments_reference_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_reference_key UNIQUE (reference);


--
-- Name: people_accounts people_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.people_accounts
    ADD CONSTRAINT people_accounts_pkey PRIMARY KEY (id);


--
-- Name: purchase_invoice_items purchase_invoice_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_invoice_items
    ADD CONSTRAINT purchase_invoice_items_pkey PRIMARY KEY (purchase_request_id, stock_item_id);


--
-- Name: purchase_invoices purchase_invoices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_invoices
    ADD CONSTRAINT purchase_invoices_pkey PRIMARY KEY (purchase_request_id);


--
-- Name: purchase_items purchase_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_items
    ADD CONSTRAINT purchase_items_pkey PRIMARY KEY (id);


--
-- Name: purchase_requests purchase_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_requests
    ADD CONSTRAINT purchase_requests_pkey PRIMARY KEY (id);


--
-- Name: purchase_requests purchase_requests_reference_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_requests
    ADD CONSTRAINT purchase_requests_reference_key UNIQUE (reference);


--
-- Name: purchase_requests purchase_requests_status_check; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.purchase_requests
    ADD CONSTRAINT purchase_requests_status_check CHECK ((status = ANY (ARRAY['PENDING_APPROVAL'::text, 'HELD'::text, 'DECLINED'::text, 'APPROVED'::text, 'PENDING_PAYMENT'::text, 'PARTIAL'::text, 'PAID'::text]))) NOT VALID;


--
-- Name: request_items request_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_items
    ADD CONSTRAINT request_items_pkey PRIMARY KEY (id);


--
-- Name: requests requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requests
    ADD CONSTRAINT requests_pkey PRIMARY KEY (id);


--
-- Name: requests requests_reference_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requests
    ADD CONSTRAINT requests_reference_key UNIQUE (reference);


--
-- Name: reversals reversals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reversals
    ADD CONSTRAINT reversals_pkey PRIMARY KEY (receipt_id);


--
-- Name: reversible_entries reversible_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reversible_entries
    ADD CONSTRAINT reversible_entries_pkey PRIMARY KEY (receipt_id);


--
-- Name: reversible_entries reversible_entries_source_type_source_reference_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reversible_entries
    ADD CONSTRAINT reversible_entries_source_type_source_reference_key UNIQUE (source_type, source_reference);


--
-- Name: saved_submissions saved_submissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saved_submissions
    ADD CONSTRAINT saved_submissions_pkey PRIMARY KEY (key);


--
-- Name: service_logs service_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_logs
    ADD CONSTRAINT service_logs_pkey PRIMARY KEY (id);


--
-- Name: settings settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.settings
    ADD CONSTRAINT settings_pkey PRIMARY KEY (key);


--
-- Name: stock_items stock_items_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_items
    ADD CONSTRAINT stock_items_name_key UNIQUE (name);


--
-- Name: stock_items stock_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_items
    ADD CONSTRAINT stock_items_pkey PRIMARY KEY (id);


--
-- Name: suppliers suppliers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suppliers
    ADD CONSTRAINT suppliers_pkey PRIMARY KEY (id);


--
-- Name: table_bookings table_bookings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_bookings
    ADD CONSTRAINT table_bookings_pkey PRIMARY KEY (id);


--
-- Name: table_bookings table_bookings_reference_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_bookings
    ADD CONSTRAINT table_bookings_reference_key UNIQUE (reference);


--
-- Name: table_bookings table_bookings_submission_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_bookings
    ADD CONSTRAINT table_bookings_submission_key_key UNIQUE (submission_key);


--
-- Name: takeout_items takeout_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.takeout_items
    ADD CONSTRAINT takeout_items_pkey PRIMARY KEY (id);


--
-- Name: takeout_movements takeout_movements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.takeout_movements
    ADD CONSTRAINT takeout_movements_pkey PRIMARY KEY (id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: approvals_pending_recent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX approvals_pending_recent ON public.approvals USING btree (created_at DESC, id DESC) WHERE (status = 'Pending'::text);


--
-- Name: booking_payment_reference_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX booking_payment_reference_unique ON public.table_bookings USING btree (lower(payment_reference)) WHERE ((bundle_id IS NULL) AND (payment_reference IS NOT NULL));


--
-- Name: invoice_items_stock; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX invoice_items_stock ON public.purchase_invoice_items USING btree (stock_item_id);


--
-- Name: item_price_history_item_effective; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX item_price_history_item_effective ON public.item_price_history USING btree (stock_item_id, effective_date DESC, id DESC);


--
-- Name: kitchen_supply_items_name_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX kitchen_supply_items_name_unique ON public.kitchen_supply_items USING btree (lower(name));


--
-- Name: kitchen_supply_movements_recent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX kitchen_supply_movements_recent ON public.kitchen_supply_movements USING btree (created_at DESC, id DESC);


--
-- Name: one_pending_replenishment; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX one_pending_replenishment ON public.requests USING btree (replenishment_stock_item_id) WHERE ((status = 'DRAFT'::text) AND (replenishment_stock_item_id IS NOT NULL));


--
-- Name: people_accounts_user_id_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX people_accounts_user_id_unique ON public.people_accounts USING btree (user_id);


--
-- Name: people_accounts_username_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX people_accounts_username_unique ON public.people_accounts USING btree (lower(username));


--
-- Name: table_booking_active_seats; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX table_booking_active_seats ON public.table_bookings USING btree (table_id, service_date, service) WHERE (status = ANY (ARRAY['BOOKED'::text, 'SEATED'::text]));


--
-- Name: takeout_items_name_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX takeout_items_name_unique ON public.takeout_items USING btree (lower(name));


--
-- Name: item_price_history append_only_price_history; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER append_only_price_history BEFORE DELETE OR UPDATE OR TRUNCATE ON public.item_price_history FOR EACH STATEMENT EXECUTE FUNCTION public.reject_price_history_change();


--
-- Name: eod_review_events immutable_eod_reviews; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_eod_reviews BEFORE DELETE OR UPDATE OR TRUNCATE ON public.eod_review_events FOR EACH STATEMENT EXECUTE FUNCTION public.reject_eod_history_change();


--
-- Name: eod_report_revisions immutable_eod_revisions; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_eod_revisions BEFORE DELETE OR UPDATE OR TRUNCATE ON public.eod_report_revisions FOR EACH STATEMENT EXECUTE FUNCTION public.reject_eod_history_change();


--
-- Name: alerts alerts_acknowledged_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.alerts
    ADD CONSTRAINT alerts_acknowledged_by_fkey FOREIGN KEY (acknowledged_by) REFERENCES public.users(id);


--
-- Name: approvals approvals_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approvals
    ADD CONSTRAINT approvals_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.purchase_requests(id);


--
-- Name: approvals approvals_purchase_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approvals
    ADD CONSTRAINT approvals_purchase_item_id_fkey FOREIGN KEY (purchase_item_id) REFERENCES public.purchase_items(id);


--
-- Name: approvals approvals_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approvals
    ADD CONSTRAINT approvals_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(id);


--
-- Name: approvals approvals_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approvals
    ADD CONSTRAINT approvals_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.users(id);


--
-- Name: audit_log audit_log_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: batches batches_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches
    ADD CONSTRAINT batches_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: batches batches_dish_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches
    ADD CONSTRAINT batches_dish_id_fkey FOREIGN KEY (dish_id) REFERENCES public.stock_items(id);


--
-- Name: batches batches_stock_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches
    ADD CONSTRAINT batches_stock_item_id_fkey FOREIGN KEY (stock_item_id) REFERENCES public.stock_items(id);


--
-- Name: booking_sms booking_sms_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_sms
    ADD CONSTRAINT booking_sms_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.table_bookings(id);


--
-- Name: bookings bookings_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: custody_receipts custody_receipts_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custody_receipts
    ADD CONSTRAINT custody_receipts_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: custody_receipts custody_receipts_correction_of_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custody_receipts
    ADD CONSTRAINT custody_receipts_correction_of_fkey FOREIGN KEY (correction_of) REFERENCES public.custody_receipts(id);


--
-- Name: deliveries deliveries_purchase_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliveries
    ADD CONSTRAINT deliveries_purchase_request_id_fkey FOREIGN KEY (purchase_request_id) REFERENCES public.purchase_requests(id);


--
-- Name: deliveries deliveries_quality_confirmed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliveries
    ADD CONSTRAINT deliveries_quality_confirmed_by_fkey FOREIGN KEY (quality_confirmed_by) REFERENCES public.users(id);


--
-- Name: deliveries deliveries_received_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliveries
    ADD CONSTRAINT deliveries_received_by_fkey FOREIGN KEY (received_by) REFERENCES public.users(id);


--
-- Name: delivery_items delivery_items_delivery_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_items
    ADD CONSTRAINT delivery_items_delivery_id_fkey FOREIGN KEY (delivery_id) REFERENCES public.deliveries(id) ON DELETE CASCADE;


--
-- Name: delivery_items delivery_items_stock_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.delivery_items
    ADD CONSTRAINT delivery_items_stock_item_id_fkey FOREIGN KEY (stock_item_id) REFERENCES public.stock_items(id);


--
-- Name: dish_ingredient_links dish_ingredient_links_dish_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dish_ingredient_links
    ADD CONSTRAINT dish_ingredient_links_dish_id_fkey FOREIGN KEY (dish_id) REFERENCES public.stock_items(id) ON DELETE CASCADE;


--
-- Name: dish_ingredient_links dish_ingredient_links_ingredient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dish_ingredient_links
    ADD CONSTRAINT dish_ingredient_links_ingredient_id_fkey FOREIGN KEY (ingredient_id) REFERENCES public.stock_items(id) ON DELETE CASCADE;


--
-- Name: eod_report_revisions eod_report_revisions_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_report_revisions
    ADD CONSTRAINT eod_report_revisions_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: eod_report_revisions eod_report_revisions_eod_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_report_revisions
    ADD CONSTRAINT eod_report_revisions_eod_report_id_fkey FOREIGN KEY (eod_report_id) REFERENCES public.eod_reports(id);


--
-- Name: eod_reports eod_reports_reviewer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_reports
    ADD CONSTRAINT eod_reports_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES public.users(id);


--
-- Name: eod_reports eod_reports_submitted_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_reports
    ADD CONSTRAINT eod_reports_submitted_by_fkey FOREIGN KEY (submitted_by) REFERENCES public.users(id);


--
-- Name: eod_review_events eod_review_events_eod_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_review_events
    ADD CONSTRAINT eod_review_events_eod_report_id_fkey FOREIGN KEY (eod_report_id) REFERENCES public.eod_reports(id);


--
-- Name: eod_review_events eod_review_events_reviewer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_review_events
    ADD CONSTRAINT eod_review_events_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES public.users(id);


--
-- Name: eod_review_events eod_review_events_revision_id_eod_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_review_events
    ADD CONSTRAINT eod_review_events_revision_id_eod_report_id_fkey FOREIGN KEY (revision_id, eod_report_id) REFERENCES public.eod_report_revisions(id, eod_report_id);


--
-- Name: eod_spoilage_entries eod_spoilage_entries_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_spoilage_entries
    ADD CONSTRAINT eod_spoilage_entries_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: eod_spoilage_entries eod_spoilage_entries_eod_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_spoilage_entries
    ADD CONSTRAINT eod_spoilage_entries_eod_report_id_fkey FOREIGN KEY (eod_report_id) REFERENCES public.eod_reports(id);


--
-- Name: eod_spoilage_entries eod_spoilage_entries_service_log_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_spoilage_entries
    ADD CONSTRAINT eod_spoilage_entries_service_log_id_fkey FOREIGN KEY (service_log_id) REFERENCES public.service_logs(id);


--
-- Name: eod_spoilage_entries eod_spoilage_entries_stock_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eod_spoilage_entries
    ADD CONSTRAINT eod_spoilage_entries_stock_item_id_fkey FOREIGN KEY (stock_item_id) REFERENCES public.stock_items(id);


--
-- Name: hermes_purchase_orders hermes_purchase_orders_purchase_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hermes_purchase_orders
    ADD CONSTRAINT hermes_purchase_orders_purchase_request_id_fkey FOREIGN KEY (purchase_request_id) REFERENCES public.purchase_requests(id);


--
-- Name: inventory_ledger inventory_ledger_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_ledger
    ADD CONSTRAINT inventory_ledger_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: inventory_ledger inventory_ledger_stock_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_ledger
    ADD CONSTRAINT inventory_ledger_stock_item_id_fkey FOREIGN KEY (stock_item_id) REFERENCES public.stock_items(id);


--
-- Name: inventory_preferences inventory_preferences_stock_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_preferences
    ADD CONSTRAINT inventory_preferences_stock_item_id_fkey FOREIGN KEY (stock_item_id) REFERENCES public.stock_items(id);


--
-- Name: item_price_history item_price_history_changed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_price_history
    ADD CONSTRAINT item_price_history_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES public.users(id);


--
-- Name: item_price_history item_price_history_delivery_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_price_history
    ADD CONSTRAINT item_price_history_delivery_id_fkey FOREIGN KEY (delivery_id) REFERENCES public.deliveries(id);


--
-- Name: item_price_history item_price_history_stock_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.item_price_history
    ADD CONSTRAINT item_price_history_stock_item_id_fkey FOREIGN KEY (stock_item_id) REFERENCES public.stock_items(id);


--
-- Name: kitchen_handoff_reconciliations kitchen_handoff_reconciliations_stock_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kitchen_handoff_reconciliations
    ADD CONSTRAINT kitchen_handoff_reconciliations_stock_item_id_fkey FOREIGN KEY (stock_item_id) REFERENCES public.stock_items(id);


--
-- Name: kitchen_handoff_reconciliations kitchen_handoff_reconciliations_trigger_receipt_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kitchen_handoff_reconciliations
    ADD CONSTRAINT kitchen_handoff_reconciliations_trigger_receipt_id_fkey FOREIGN KEY (trigger_receipt_id) REFERENCES public.custody_receipts(id);


--
-- Name: kitchen_supply_movements kitchen_supply_movements_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kitchen_supply_movements
    ADD CONSTRAINT kitchen_supply_movements_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: kitchen_supply_movements kitchen_supply_movements_supply_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kitchen_supply_movements
    ADD CONSTRAINT kitchen_supply_movements_supply_item_id_fkey FOREIGN KEY (supply_item_id) REFERENCES public.kitchen_supply_items(id);


--
-- Name: payment_invoice_reads payment_invoice_reads_purchase_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_invoice_reads
    ADD CONSTRAINT payment_invoice_reads_purchase_request_id_fkey FOREIGN KEY (purchase_request_id) REFERENCES public.purchase_requests(id) ON DELETE CASCADE;


--
-- Name: payment_invoice_reads payment_invoice_reads_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_invoice_reads
    ADD CONSTRAINT payment_invoice_reads_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: payment_price_adjustments payment_price_adjustments_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_price_adjustments
    ADD CONSTRAINT payment_price_adjustments_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: payment_price_adjustments payment_price_adjustments_payment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_price_adjustments
    ADD CONSTRAINT payment_price_adjustments_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id) ON DELETE CASCADE;


--
-- Name: payment_price_adjustments payment_price_adjustments_purchase_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_price_adjustments
    ADD CONSTRAINT payment_price_adjustments_purchase_item_id_fkey FOREIGN KEY (purchase_item_id) REFERENCES public.purchase_items(id) ON DELETE SET NULL;


--
-- Name: payment_price_adjustments payment_price_adjustments_purchase_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_price_adjustments
    ADD CONSTRAINT payment_price_adjustments_purchase_request_id_fkey FOREIGN KEY (purchase_request_id) REFERENCES public.purchase_requests(id) ON DELETE CASCADE;


--
-- Name: payments payments_approved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.users(id);


--
-- Name: payments payments_prepared_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_prepared_by_fkey FOREIGN KEY (prepared_by) REFERENCES public.users(id);


--
-- Name: payments payments_purchase_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_purchase_request_id_fkey FOREIGN KEY (purchase_request_id) REFERENCES public.purchase_requests(id);


--
-- Name: payments payments_released_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_released_by_fkey FOREIGN KEY (released_by) REFERENCES public.users(id);


--
-- Name: people_accounts people_accounts_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.people_accounts
    ADD CONSTRAINT people_accounts_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: purchase_invoice_items purchase_invoice_items_purchase_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_invoice_items
    ADD CONSTRAINT purchase_invoice_items_purchase_request_id_fkey FOREIGN KEY (purchase_request_id) REFERENCES public.purchase_invoices(purchase_request_id) ON DELETE CASCADE;


--
-- Name: purchase_invoice_items purchase_invoice_items_stock_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_invoice_items
    ADD CONSTRAINT purchase_invoice_items_stock_item_id_fkey FOREIGN KEY (stock_item_id) REFERENCES public.stock_items(id);


--
-- Name: purchase_invoices purchase_invoices_purchase_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_invoices
    ADD CONSTRAINT purchase_invoices_purchase_request_id_fkey FOREIGN KEY (purchase_request_id) REFERENCES public.purchase_requests(id);


--
-- Name: purchase_invoices purchase_invoices_recorded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_invoices
    ADD CONSTRAINT purchase_invoices_recorded_by_fkey FOREIGN KEY (recorded_by) REFERENCES public.users(id);


--
-- Name: purchase_items purchase_items_purchase_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_items
    ADD CONSTRAINT purchase_items_purchase_request_id_fkey FOREIGN KEY (purchase_request_id) REFERENCES public.purchase_requests(id) ON DELETE CASCADE;


--
-- Name: purchase_items purchase_items_stock_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_items
    ADD CONSTRAINT purchase_items_stock_item_id_fkey FOREIGN KEY (stock_item_id) REFERENCES public.stock_items(id);


--
-- Name: purchase_requests purchase_requests_approved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_requests
    ADD CONSTRAINT purchase_requests_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.users(id);


--
-- Name: purchase_requests purchase_requests_prepared_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_requests
    ADD CONSTRAINT purchase_requests_prepared_by_fkey FOREIGN KEY (prepared_by) REFERENCES public.users(id);


--
-- Name: purchase_requests purchase_requests_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_requests
    ADD CONSTRAINT purchase_requests_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.requests(id);


--
-- Name: purchase_requests purchase_requests_supplier_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_requests
    ADD CONSTRAINT purchase_requests_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers(id);


--
-- Name: request_items request_items_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_items
    ADD CONSTRAINT request_items_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.requests(id) ON DELETE CASCADE;


--
-- Name: request_items request_items_stock_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.request_items
    ADD CONSTRAINT request_items_stock_item_id_fkey FOREIGN KEY (stock_item_id) REFERENCES public.stock_items(id);


--
-- Name: requests requests_approved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requests
    ADD CONSTRAINT requests_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.users(id);


--
-- Name: requests requests_received_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requests
    ADD CONSTRAINT requests_received_by_fkey FOREIGN KEY (received_by) REFERENCES public.users(id);


--
-- Name: requests requests_replenishment_stock_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requests
    ADD CONSTRAINT requests_replenishment_stock_item_id_fkey FOREIGN KEY (replenishment_stock_item_id) REFERENCES public.stock_items(id);


--
-- Name: requests requests_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requests
    ADD CONSTRAINT requests_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(id);


--
-- Name: reversals reversals_receipt_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reversals
    ADD CONSTRAINT reversals_receipt_id_fkey FOREIGN KEY (receipt_id) REFERENCES public.custody_receipts(id);


--
-- Name: reversible_entries reversible_entries_receipt_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reversible_entries
    ADD CONSTRAINT reversible_entries_receipt_id_fkey FOREIGN KEY (receipt_id) REFERENCES public.custody_receipts(id);


--
-- Name: service_logs service_logs_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_logs
    ADD CONSTRAINT service_logs_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: service_logs service_logs_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_logs
    ADD CONSTRAINT service_logs_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batches(id);


--
-- Name: service_logs service_logs_stock_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_logs
    ADD CONSTRAINT service_logs_stock_item_id_fkey FOREIGN KEY (stock_item_id) REFERENCES public.stock_items(id);


--
-- Name: table_bookings table_bookings_bundle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_bookings
    ADD CONSTRAINT table_bookings_bundle_id_fkey FOREIGN KEY (bundle_id) REFERENCES public.table_bookings(id);


--
-- Name: table_bookings table_bookings_payment_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_bookings
    ADD CONSTRAINT table_bookings_payment_reviewed_by_fkey FOREIGN KEY (payment_reviewed_by) REFERENCES public.users(id);


--
-- Name: table_bookings table_bookings_table_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_bookings
    ADD CONSTRAINT table_bookings_table_id_fkey FOREIGN KEY (table_id) REFERENCES public.dining_tables(id);


--
-- Name: takeout_movements takeout_movements_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.takeout_movements
    ADD CONSTRAINT takeout_movements_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: takeout_movements takeout_movements_raw_stock_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.takeout_movements
    ADD CONSTRAINT takeout_movements_raw_stock_item_id_fkey FOREIGN KEY (raw_stock_item_id) REFERENCES public.stock_items(id);


--
-- Name: takeout_movements takeout_movements_takeout_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.takeout_movements
    ADD CONSTRAINT takeout_movements_takeout_item_id_fkey FOREIGN KEY (takeout_item_id) REFERENCES public.takeout_items(id);


--
-- PostgreSQL database dump complete
--

\unrestrict tCfDpS3RIUr50Oa076Ibffv7JUb4vXR7XW0tzJfVOVECDhZTLbrDQBC82A4mzl0

