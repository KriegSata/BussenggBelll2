# Design Document

## Overview

Booking confirmation SMS messages sent through SMS API PH stay `pending` with an empty gateway response, and a message sent at 12:03 PM Asia/Manila appears as 8:03 PM. The Provider's `createdAt` and `updatedAt` contain Manila local time labeled as UTC. Separately, the application sets `booking_sms.status='SENT'` as soon as the Provider acknowledges submission, and the Accountant_View labels that "Accepted by provider". Nothing the application knows supports a stronger claim.

This design makes four changes:

1. The application records `sent_at` from its own clock and never reads Provider timestamps.
2. Delivery state becomes truthful. `SENT` is replaced by `ACCEPTED_UNCONFIRMED`, `DELIVERED` and `DELIVERY_FAILED`.
3. The Provider message ID is captured from the send response, one per Segment, and a Status_Poller is built but dormant until a Status_Endpoint is documented.
4. A migration adds the storage, and `docs/SMS-PROVIDER-ISSUE.md` is updated as the report to the Provider.

The application is JavaScript on Node with PostgreSQL. Code examples use JavaScript in the style of the existing files.

### Status_Endpoint discovery outcome

**Outcome: no Status_Endpoint was found. The application ships in "accepted, delivery unconfirmed" mode (Requirement 5.6).**

Sources checked:

| Source | Result |
| --- | --- |
| `docs/BOOKING-PAYMENTS.md` | Links the Provider's quickstart and FAQ at `https://smsapiph.netlify.app/documentation`. Records the endpoint, JSON fields, `x-api-key` header, 160-character limit and 6 requests per minute. Says the quickstart shows no successful send response and no guaranteed message ID. No status path. |
| `docs/SMS-PROVIDER-ISSUE.md` | Shows the Provider exposes a message record with `status`, `createdAt` and `updatedAt`, but only via a dashboard. No API path for reading it. |
| `src/booking-sms.js` | The adapter comment states the quickstart documents no message ID. No status call. |
| `https://smsapiph.netlify.app/documentation` | Client-rendered page. The fetch tool returned no readable content. |
| `https://smsapiph.onrender.com`, `/docs`, `/api/v1/docs`, `/quickstart` | HTTP 404 on each. |
| Web search for the Provider's API documentation | No public documentation found. Results were unrelated services. |

Not done: guessing paths such as `/api/v1/status/{id}` or `/api/v1/messages/{id}`. Those requests would carry the production API key to undocumented URLs, and the adapter's own comment forbids guessing from an API key. The path stays unknown until the Provider documents it.

Consequences:

- The send endpoint is unchanged. The adapter's `status` configuration is `null` for `smsapiph`, so the Status_Poller returns before touching the database.
- The poller, its status vocabulary mapping and its tests are built against an injected endpoint. Enabling it later means filling in the adapter's `status` block and nothing else.
- `docs/SMS-PROVIDER-ISSUE.md` records this outcome and asks the Provider to document the endpoint (Requirement 9.4, 9.8).

## Architecture

```mermaid
flowchart LR
  A[Accountant confirms payment] --> B[dispatch]
  B -->|per unaccepted segment| C[send smsapiph adapter]
  C -->|200, success true| D[extractProviderId]
  D --> E[(booking_sms: provider_ids, segment_status, sent_at)]
  E --> F[deriveDeliveryState]
  F --> G[status = ACCEPTED_UNCONFIRMED]
  H[Server interval 30s] --> I[pollStatuses]
  I -->|adapter.status is null| J[return]
  I -->|endpoint configured| K[selectDue]
  K --> L[Status_Endpoint]
  L --> M[applyStatus]
  M --> E
  E --> N[GET /api/booking-payments]
  N --> O[Accountant_View: label, Manila time, n/total]
```

Files touched:

| File | Change |
| --- | --- |
| `src/booking-sms.js` | ID extraction, per-segment dispatch, state derivation, retry rules, Status_Poller, error scrubbing. |
| `src/table-bookings.js` | Startup migration, where the `booking_sms` table is created today. `scripts/migrate.js` runs it unchanged through `src/database/migrate`. |
| `src/booking-payment.js` | The accountant list query returns `sent_at` and per-segment status. |
| `src/server.js` | One interval that calls `pollStatuses`, next to the existing booking-expiry interval. |
| `public/booking-payments.js` | New labels, Manila time, accepted/total display. |
| `docs/SMS-PROVIDER-ISSUE.md` | Report update. `docs/BOOKING-PAYMENTS.md` gets a one-line fix where it says "Accepted by provider". |
| `tests/booking-sms.test.js`, `tests/table-bookings.test.js` | New and updated tests. The existing wait for status `SENT` becomes `ACCEPTED_UNCONFIRMED`. |

## Components and Interfaces

### Delivery states

| `status` value | Label in Accountant_View | Written by |
| --- | --- | --- |
| `NOT_QUEUED` (derived, no row) | unchanged | list query |
| `PENDING` | Queued | existing |
| `NOT_CONFIGURED` | Provider not connected | existing |
| `SENDING` | Sending | existing |
| `FAILED` | Rejected, retry available | existing, provider rejected before acceptance |
| `UNKNOWN` | Delivery uncertain, check provider | existing, timeout or unreadable response |
| `ACCEPTED_UNCONFIRMED` | Accepted, delivery unconfirmed | new |
| `DELIVERED` | Delivered | new, only from the poller |
| `DELIVERY_FAILED` | Delivery failed | new, only from the poller |
| `SENT` | Accepted, delivery unconfirmed | legacy, never written, mapped defensively |

### `src/booking-sms.js`

```js
const SEG = { ACCEPTED: 'ACCEPTED', DELIVERED: 'DELIVERED', FAILED: 'FAILED' };

// Pure. segmentStatus is an array of length >= 0; entries are SEG values or null.
// Returns null while some Segment has no acceptance, so the caller keeps its own state.
function deriveDeliveryState(total, segmentStatus) {
  const s = Array.from({ length: total }, (_, i) => segmentStatus?.[i] ?? null);
  if (s.includes(SEG.FAILED)) return 'DELIVERY_FAILED';
  if (s.includes(null)) return null;
  return s.every(x => x === SEG.DELIVERED) ? 'DELIVERED' : 'ACCEPTED_UNCONFIRMED';
}

// Pure. Reads the id from the documented-or-likely locations; returns null when absent.
const ID_PATHS = [['messageId'], ['message_id'], ['id'], ['data', 'messageId'], ['data', 'id'], ['data', '_id']];
function extractProviderId(data) {
  for (const path of ID_PATHS) {
    const v = path.reduce((o, k) => o?.[k], data);
    if ((typeof v === 'string' || typeof v === 'number') && /^[\w-]{1,128}$/.test(String(v))) return String(v);
  }
  return null;
}
```

The Provider's quickstart does not document the ID field. `ID_PATHS` is a tolerant list, and the Provider report asks for the real field name. The sample ID in the report (`zEB-ixFL57D5LESXl9uOX`) matches the pattern. The pattern also keeps the stored value from carrying arbitrary text.

`send` for `smsapiph` keeps the same endpoint, headers and body. It now returns `{configured:true, accepted:true, providerId: extractProviderId(data)}`. Success still requires HTTP 200, `success===true` and no `error`. Provider `createdAt` and `updatedAt` are never read.

`dispatch(db, id, clock = () => new Date())` changes from a contiguous `segments_sent` prefix to per-segment tracking:

```js
const todo = segments.map((_, i) => i).filter(i => !segStatus[i]);   // only unaccepted segments
for (const i of todo) {
  const r = await module.exports.send({ phone: row.phone, message: segments[i], idempotencyKey: `booking-${id}-${i + 1}` });
  if (!r.configured) { /* set NOT_CONFIGURED, return, as today */ }
  segStatus[i] = SEG.ACCEPTED; ids[i] = r.providerId ?? null;
  // One statement: id, segment status, count and sent_at are stored together, before the next send.
  await db.prepare(`UPDATE booking_sms SET provider_ids=?::jsonb, segment_status=?::jsonb,
      segments_sent=?, sent_at=?::timestamptz WHERE booking_id=?`)
    .run(JSON.stringify(ids), JSON.stringify(segStatus), count(segStatus), clock().toISOString(), id);
}
const state = deriveDeliveryState(segments.length, segStatus);   // never null here
await db.prepare('UPDATE booking_sms SET status=? WHERE booking_id=?').run(state, id);
```

`provider_ids` and `segment_status` are JSON arrays indexed by Segment. An entry with no ID is `null`. The legacy `provider_id` column is no longer written. The same-provider check after partial acceptance stays. Every `last_error` write goes through `scrub` (below).

`retry(db, id, body)` rules:

| Current `status` | `retryUncertain` not true | `retryUncertain === true` |
| --- | --- | --- |
| `PENDING`, `NOT_CONFIGURED`, `FAILED` | queued, as today | queued |
| `UNKNOWN` | 409, names duplicate-message risk | set `FAILED`, queued |
| `DELIVERY_FAILED` | 409, names duplicate-message risk | set `FAILED`; each segment whose status is `FAILED` is reset to `null` and its ID to `null`; queued |
| `ACCEPTED_UNCONFIRMED`, `DELIVERED` | 409 | 409 (acknowledgment does not override) |
| `SENDING` | 409 | 409 |

The duplicate-risk message text stays "Acknowledge the duplicate-message risk before retrying." Resetting only `FAILED` segments means `dispatch` resubmits exactly those.

`scrub(text, env)` replaces the configured API key and any run of 9 or more digits, with or without `+`, with `[redacted]`. It is applied to every value stored in `last_error` and every message logged by the poller. Current messages are fixed strings, so this is a guard against future changes.

### Status_Poller (in `src/booking-sms.js`)

The adapter configuration holds the discovery result:

```js
const STATUS = {
  smsapiph: null, // set to { url: id => `.../${encodeURIComponent(id)}`, final: { delivered: 'DELIVERED', failed: 'FAILED' }, pending: ['pending','queued','sent'] } once documented
};
```

```js
// Pure. rows: [{booking_id, provider_ids, segment_status, sent_at, last_status_check_at}]
// Returns [{booking_id, index, id}] for Segments to query now.
function selectDue(rows, now, { minIntervalMs = 60_000, maxAgeMs = 24 * 3600_000 } = {}) { /* ... */ }

// Pure. Returns { segmentStatus, unrecognized } for one Provider reply.
function applyStatus(prev, index, providerStatus, config) { /* ... */ }

async function pollStatuses(db, { env = process.env, request = fetch, clock = () => new Date() } = {}) {
  const provider = (env.BOOKING_SMS_PROVIDER || '').trim().toLowerCase();
  const config = STATUS[provider];
  if (!config || !env.BOOKING_SMS_API_KEY) return { polled: 0 };   // Requirement 5.6, no database access
  /* load ACCEPTED_UNCONFIRMED rows, selectDue, GET each id with x-api-key,
     applyStatus, deriveDeliveryState, UPDATE, set last_status_check_at */
}
```

Behavior:

- A Segment is due when it has a stored ID, its status is `ACCEPTED`, it was accepted less than 24 hours ago, and its row has no check within the last 60 seconds. `last_status_check_at` is per row, so the interval per ID is at least 60 seconds. `selectDue` applies only these rules. `pollStatuses` then takes at most 5 of the due Segments per tick, oldest check first, as a separate cap on status calls.
- The request uses the same `x-api-key` header, `redirect:'error'` and a 12-second timeout.
- A final status stores `DELIVERED` or `FAILED` in `segment_status[index]`. The Segment is no longer selected.
- A Segment older than 24 hours with no final result is no longer selected. The row stays `ACCEPTED_UNCONFIRMED`.
- A network error, timeout, non-2xx reply or unreadable body changes nothing except `last_status_check_at`.
- A status outside the adapter's recognized set changes no state. The value, truncated to 64 characters of `[\w .-]`, is saved in `last_unrecognized_status`.
- After each update, `deriveDeliveryState` sets the row status. Rows already at `DELIVERY_FAILED` or `DELIVERED` are excluded from polling.

`server.js` adds a 30-second interval, guarded against overlap and `unref()`ed like the booking-expiry timer. With `STATUS.smsapiph === null` each tick returns immediately.

### `src/booking-payment.js`

The accountant list query adds `s.sent_at AS sms_sent_at` and `s.segment_status AS sms_segment_status`. `segments_sent` and `segments_total` stay. No Provider timestamp or ID is returned.

### `public/booking-payments.js`

```js
const SMS_LABELS = {
  NOT_CONFIGURED: 'Provider not connected', PENDING: 'Queued', SENDING: 'Sending',
  ACCEPTED_UNCONFIRMED: 'Accepted, delivery unconfirmed', SENT: 'Accepted, delivery unconfirmed',
  DELIVERED: 'Delivered', DELIVERY_FAILED: 'Delivery failed',
  FAILED: 'Rejected, retry available', UNKNOWN: 'Delivery uncertain, check provider',
};
const manilaTime = iso => iso ? new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) : '';
```

- `en-US` with `timeZone:'Asia/Manila'` gives "12:03 PM". Recent ICU versions put a narrow no-break space (U+202F) before "PM", so tests normalize whitespace.
- The label cell shows the label, then `manilaTime(sms_sent_at)` when present, then "n / total messages accepted" when `segments_total > 1`, then the escaped `sms_error`.
- The cell for `ACCEPTED_UNCONFIRMED` contains neither "Sent" nor "Delivered". `DELIVERY_FAILED` shows the Retry SMS control with the duplicate-risk acknowledgment, like `UNKNOWN`. `ACCEPTED_UNCONFIRMED` and `DELIVERED` show no retry control.

### Migration (`src/table-bookings.js`, run by `scripts/migrate.js`)

The project's migrations are idempotent startup statements. The new block runs after the existing `booking_sms` statements:

```sql
ALTER TABLE booking_sms ADD COLUMN IF NOT EXISTS provider_ids JSONB;
ALTER TABLE booking_sms ADD COLUMN IF NOT EXISTS segment_status JSONB;
ALTER TABLE booking_sms ADD COLUMN IF NOT EXISTS last_status_check_at TIMESTAMPTZ;
ALTER TABLE booking_sms ADD COLUMN IF NOT EXISTS last_unrecognized_status TEXT;

-- Backfill per-segment status for rows that already accepted at least one Segment.
UPDATE booking_sms
   SET segment_status = to_jsonb(array_fill('ACCEPTED'::text, ARRAY[GREATEST(segments_sent, CASE WHEN status='SENT' THEN 1 ELSE 0 END)]))
 WHERE segment_status IS NULL AND (segments_sent > 0 OR status = 'SENT');

-- Copy the single legacy id.
UPDATE booking_sms SET provider_ids = jsonb_build_array(provider_id)
 WHERE provider_ids IS NULL AND provider_id IS NOT NULL AND COALESCE(segments_sent, 0) <= 1;

-- Convert the legacy state.
UPDATE booking_sms SET status = 'ACCEPTED_UNCONFIRMED' WHERE status = 'SENT';

```

`booking_sms.status` is a plain `TEXT` column with no CHECK constraint (see the `CREATE TABLE` in `src/table-bookings.js`), so the new values need no schema change. Adding a CHECK now could make startup fail on any unexpected legacy value, so the migration does not add one.

Design points:

- No row is deleted or rewritten except for the three targeted updates, so existing rows are preserved.
- A second run finds no `SENT` rows, no null `segment_status` rows with accepted segments and no null `provider_ids` rows with a legacy ID, so it changes no data. Column adds use `IF NOT EXISTS` and the constraint is guarded.
- `SENT` remains readable as a legacy value. Nothing writes it.
- Legacy rows with more than one accepted Segment keep `provider_ids` null. The old code overwrote `provider_id` on each Segment, so its position cannot be recovered. SMS API PH rows never stored an ID anyway.
- `last_error` is untouched.

### `docs/SMS-PROVIDER-ISSUE.md`

The report keeps its current content and adds these sections. It contains no API key, recipient number or user ID. The existing message ID is a Provider record ID and stays.

1. Timestamp defect. A message sent at 12:03 PM Asia/Manila has `createdAt` and `updatedAt` of `2026-11-16T12:03:41.069Z`. The dashboard shows 8:03 PM.
2. Status stays `pending` with an empty gateway response.
3. Request: document the message ID field in the send response.
4. Request: document a status endpoint, path, authentication and status values.
5. Request: confirm whether email and push fallback can be disabled.
6. Request: confirm whether a pending message can be retried without a duplicate.
7. Application workaround: `sent_at` from the application clock, label "Accepted, delivery unconfirmed".
8. Discovery outcome, copied from the table in this design.

## Data Models

`booking_sms` after migration:

| Column | Type | Meaning |
| --- | --- | --- |
| `booking_id` | integer, PK | unchanged |
| `phone`, `message` | text | unchanged |
| `status` | text | Delivery_State |
| `segments` | jsonb | exact Segment texts, unchanged |
| `segments_sent` | integer | count of accepted Segments, kept for the accountant list |
| `sms_provider` | text | unchanged |
| `provider_id` | text | legacy, read by the migration only |
| `provider_ids` | jsonb | array indexed by Segment, `null` where the Provider returned no ID |
| `segment_status` | jsonb | array indexed by Segment, each `null`, `ACCEPTED`, `DELIVERED` or `FAILED` |
| `sent_at` | timestamptz | application clock time of the latest Segment acceptance |
| `last_status_check_at` | timestamptz | last poll of this row |
| `last_unrecognized_status` | text | last status the application did not recognize, at most 64 characters |
| `last_error` | text | scrubbed message |
| `created_at` | timestamptz | unchanged |

`sent_at` is updated on each Segment acceptance. For a single-Segment message it is the acceptance time. For a multi-Segment message it is the time of the last accepted Segment, which makes the 24-hour poll window start no earlier than the last submission.

## Error Handling

| Situation | Result |
| --- | --- |
| HTTP 400, 401, 403, 413, 422, 429 from send | `FAILED`, fixed message, Retry SMS available, as today |
| Timeout, 5xx, unreadable body, `success` not true | `UNKNOWN`, fixed message, acknowledgment needed to retry, as today |
| HTTP 200, `success:true`, no ID | Segment recorded as `ACCEPTED` with ID `null`. The row ends `ACCEPTED_UNCONFIRMED` |
| Failure after some Segments were accepted | Accepted Segments and IDs stay stored. Retry submits only the rest |
| Status query fails or times out | Row state is kept. The next tick can retry after 60 seconds |
| Status value not recognized | Row state is kept. Value saved in `last_unrecognized_status` |
| Retry requested in `ACCEPTED_UNCONFIRMED` or `DELIVERED` | 409. Acknowledgment does not override |
| Retry requested in `DELIVERY_FAILED` or `UNKNOWN` without acknowledgment | 409 naming the duplicate-message risk |
| Poller runs with no Status_Endpoint | Returns at once. No query, no database access |

Logs and stored errors contain fixed text plus the booking ID. They never contain the API key, a phone number or the raw Provider body.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Sent_At comes from the application clock

For any Provider response body, including any `createdAt` and `updatedAt` values, and any injected clock time, after the Provider accepts a Segment the stored `sent_at` equals the injected clock time, and no stored or returned SMS field contains either Provider timestamp.

**Validates: Requirements 1.1, 1.2**

### Property 2: Manila display of Sent_At

For any instant, the Accountant_View time string equals that instant formatted in Asia/Manila (UTC+8, no daylight saving). In particular 04:03 UTC displays as 12:03 PM.

**Validates: Requirements 1.3, 1.4**

### Property 3: Delivery state derivation

For any Segment count and any per-Segment status list with entries `null`, `ACCEPTED`, `DELIVERED` or `FAILED`, `deriveDeliveryState` returns `DELIVERY_FAILED` if any entry is `FAILED`. Otherwise it returns `null` if any entry is `null`, `DELIVERED` if every entry is `DELIVERED`, and `ACCEPTED_UNCONFIRMED` in every remaining case. A status of `DELIVERED` is never produced while any Segment lacks a delivery report.

**Validates: Requirements 2.1, 2.2, 4.4, 4.5**

### Property 4: Labels reflect state

For any delivery state and any Segment counts, the rendered cell contains the label from the state table. For `ACCEPTED_UNCONFIRMED` it contains neither "Sent" nor "Delivered". When the total is greater than one it contains "accepted / total" with the stored counts, and when the total is one it contains no count.

**Validates: Requirements 2.3, 2.4, 2.5, 2.6, 4.6**

### Property 5: Provider ID extraction

For any send response with HTTP 200 and `success:true`, if the ID is present at any of the listed locations with a valid value, `extractProviderId` returns it as a string. If no location has a valid value it returns `null`, the Segment is still accepted, and the row state is `ACCEPTED_UNCONFIRMED`.

**Validates: Requirements 3.1, 3.3**

### Property 6: IDs are stored with acceptance, in Segment order

For any message split into N Segments, any per-Segment ID or no-ID, and any failure point k, after the failure the first k stored IDs equal the IDs returned in Segment order, `segments_sent` equals the count of non-null `segment_status` entries, and no Segment is recorded as accepted without its ID entry having been written in the same statement.

**Validates: Requirements 3.2, 4.2**

### Property 7: Segmentation

For any message string, every Segment has at most 160 characters. A message of at most 160 characters yields one unmodified Segment. For longer messages the concatenation of the Segment bodies, with the `[i/n] ` prefixes removed, equals the original message.

**Validates: Requirements 4.1**

### Property 8: Resume submits only unaccepted Segments

For any N Segments with any subset already accepted, `dispatch` calls `send` exactly once for each unaccepted Segment, in order, and never for an accepted Segment.

**Validates: Requirements 4.3**

### Property 9: Poll selection

For any set of rows, any clock time and any last-check times, `selectDue` returns exactly the Segments that have an ID, status `ACCEPTED`, `sent_at` less than 24 hours before the clock time, and a row last check at least 60 seconds before the clock time (or none). It never returns a Segment with status `DELIVERED` or `FAILED`.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4**

### Property 10: Poll results are applied safely

For any current row state and any Provider reply, a recognized final status sets only that Segment's status and the row status equals `deriveDeliveryState` of the result. A network error, timeout, non-2xx reply or unreadable body leaves `status` and `segment_status` unchanged. A status string outside the recognized set leaves them unchanged and is saved, truncated, in `last_unrecognized_status`.

**Validates: Requirements 5.3, 5.5, 5.8**

### Property 11: Migration preserves data and is idempotent

For any set of existing `booking_sms` rows, running the migration keeps every row, converts every `SENT` row to `ACCEPTED_UNCONFIRMED`, leaves every other `status` unchanged, and copies each legacy `provider_id` into `provider_ids` for rows with at most one accepted Segment. Running it a second time completes without error and leaves all data identical to after the first run.

**Validates: Requirements 6.3, 6.4, 6.5, 6.6**

### Property 12: Retry guard

For any row in `ACCEPTED_UNCONFIRMED` or `DELIVERED` and any `retryUncertain` value, `retry` rejects with 409 and changes nothing. For any row in `DELIVERY_FAILED` or `UNKNOWN` without `retryUncertain:true`, `retry` rejects with a message containing "duplicate-message risk" and changes nothing.

**Validates: Requirements 7.1, 7.3**

### Property 13: Failed-segment retry

For any `DELIVERY_FAILED` row with any mix of `ACCEPTED`, `DELIVERED` and `FAILED` Segments, a retry with `retryUncertain:true` resets exactly the `FAILED` Segments to unaccepted, leaves all other Segments and their IDs unchanged, and queues the row.

**Validates: Requirements 7.2**

### Property 14: No secrets leak

For any API key string and any recipient number, and for any failure path in `send`, `dispatch` or `pollStatuses`, no log entry, thrown error message, stored `last_error`, stored status record or API response contains the key or the digits of the number.

**Validates: Requirements 8.1, 8.2, 8.3**

## Testing Strategy

The project uses `node:test` (see `tests/booking-sms.test.js`). Property tests need a generator library. `fast-check` is the standard choice for Node, and the tasks phase will add it as a dev dependency. Each property test runs at least 100 iterations and carries a tag comment of the form **Feature: sms-delivery-pending-fix, Property N: title**.

Property tests (pure logic, no network, no database unless noted):

- Properties 2, 3, 4, 5, 7, 9: pure functions (`manilaTime`, `deriveDeliveryState`, label render, `extractProviderId`, `segmentMessage`, `selectDue`).
- Properties 1, 6, 8, 10, 12, 13, 14: `send` takes an injected `request`, and `dispatch`, `retry` and `pollStatuses` take the existing test database (`createTestDatabase`) with `send` mocked, as the existing tests do. Poll tests inject `request`, `clock` and a status configuration. Real SMS calls are never made.
- Property 11: the test database. Insert generated legacy rows, run the migration function twice, compare snapshots.

Example and integration tests:

- Send endpoint URL and headers are unchanged (3.4) and the poller sends `x-api-key` (5.7).
- With `STATUS.smsapiph === null`, `pollStatuses` makes no request and no query, and a confirmed booking ends `ACCEPTED_UNCONFIRMED` (5.6).
- Migration schema check: columns exist and a row can be stored with each of the three new status values (6.1, 6.2).
- Label table: one assertion per state (2.3 to 2.5).
- `docs/SMS-PROVIDER-ISSUE.md` contains each required section (9.1 to 9.8) and matches none of: the configured key, a `+639` or `09` followed by nine digits, or a user-ID pattern (8.4).
- Update the existing test that waits for `SENT` to wait for `ACCEPTED_UNCONFIRMED`.

Not property-tested: the visual layout of the Accountant_View, and the Provider's actual behavior, which only the Provider can confirm.
