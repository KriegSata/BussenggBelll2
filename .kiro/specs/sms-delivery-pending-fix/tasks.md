# Implementation Plan: SMS Delivery Pending Fix

## Overview

The implementation language is JavaScript on Node with PostgreSQL, using `node:test`. Work proceeds in this order: test tooling, database migration, pure delivery-state logic and per-segment dispatch in `src/booking-sms.js`, the Status_Poller (dormant while `STATUS.smsapiph` is `null`), the accountant list query and UI, test updates, then documentation. New property tests go in separate files under `tests/` so they can be written in parallel. Real SMS calls are never made; tests mock `send` and inject `request` and `clock`.

## Tasks

- [ ] 1. Add property-testing tooling
  - [ ] 1.1 Add `fast-check` as a dev dependency
    - Run `npm install --save-dev fast-check` so `package.json` and `package-lock.json` are updated
    - Confirm `require('fast-check')` loads under the existing `node:test` setup
    - _Requirements: none (supports the Testing Strategy for Properties 1 to 14)_

- [ ] 2. Add the delivery data migration
  - [ ] 2.1 Add the migration block to `src/table-bookings.js`
    - Add columns `provider_ids JSONB`, `segment_status JSONB`, `last_status_check_at TIMESTAMPTZ`, `last_unrecognized_status TEXT` with `ADD COLUMN IF NOT EXISTS`
    - Backfill `segment_status` for rows that already accepted a Segment, copy legacy `provider_id` into `provider_ids` for rows with at most one accepted Segment, and convert `SENT` rows to `ACCEPTED_UNCONFIRMED`
    - Add no status CHECK constraint: `booking_sms.status` is plain `TEXT` today and already accepts the new values
    - Place the block after the existing `booking_sms` statements so `scripts/migrate.js` runs it unchanged
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_

  - [ ]* 2.2 Write property test for the migration
    - Create `tests/migration.property.test.js`
    - **Property 11: Migration preserves data and is idempotent**
    - Insert generated legacy rows into the test database, run the migration twice, compare snapshots
    - **Validates: Requirements 6.3, 6.4, 6.5, 6.6**

  - [ ]* 2.3 Write schema unit tests for the migration
    - Create `tests/migration.test.js`
    - Assert the four new columns exist and a row can be stored with each of the three new states
    - _Requirements: 6.1, 6.2_

- [ ] 3. Implement delivery state, ID capture and retry rules in `src/booking-sms.js`
  - [ ] 3.1 Add pure helpers and export them
    - Implement `SEG`, `deriveDeliveryState`, `extractProviderId` with `ID_PATHS`, and `scrub(text, env)`
    - Export them for tests
    - _Requirements: 2.1, 2.2, 3.1, 3.3, 4.4, 4.5, 8.1, 8.2_

  - [ ]* 3.2 Write property tests for state derivation and ID extraction
    - Create `tests/sms-state.property.test.js`
    - **Property 3: Delivery state derivation**
    - **Validates: Requirements 2.1, 2.2, 4.4, 4.5**
    - **Property 5: Provider ID extraction**
    - **Validates: Requirements 3.1, 3.3**

  - [ ] 3.3 Rework `send` and `dispatch` for per-segment tracking
    - `send` for `smsapiph` keeps the endpoint `https://smsapiph.onrender.com/api/v1/send/sms`, headers and body, returns `providerId: extractProviderId(data)`, and never reads `createdAt` or `updatedAt`
    - `dispatch(db, id, clock)` submits only Segments with no stored acceptance and writes `provider_ids`, `segment_status`, `segments_sent` and `sent_at` (from `clock()`) in one statement per Segment
    - Set the final row status from `deriveDeliveryState`, so full acceptance gives `ACCEPTED_UNCONFIRMED`, and stop writing `SENT` and legacy `provider_id`
    - Pass every `last_error` value through `scrub`
    - _Requirements: 1.1, 1.2, 2.1, 3.1, 3.2, 3.3, 3.4, 4.1, 4.2, 4.3, 4.4, 8.1, 8.2_

  - [ ] 3.4 Rework `retry` rules
    - Reject `ACCEPTED_UNCONFIRMED`, `DELIVERED` and `SENDING` with 409 regardless of acknowledgment
    - For `UNKNOWN` and `DELIVERY_FAILED` without `retryUncertain:true`, return 409 with "Acknowledge the duplicate-message risk before retrying."
    - With acknowledgment, `DELIVERY_FAILED` resets only `FAILED` Segments and their IDs to `null`, sets `FAILED` and queues the row
    - _Requirements: 7.1, 7.2, 7.3_

  - [ ]* 3.5 Write property tests for dispatch
    - Create `tests/sms-dispatch.property.test.js`
    - **Property 1: Sent_At comes from the application clock**
    - **Validates: Requirements 1.1, 1.2**
    - **Property 6: IDs are stored with acceptance, in Segment order**
    - **Validates: Requirements 3.2, 4.2**
    - **Property 8: Resume submits only unaccepted Segments**
    - **Validates: Requirements 4.3**

  - [ ]* 3.6 Write property test for segmentation
    - Create `tests/sms-segmentation.property.test.js`
    - **Property 7: Segmentation**
    - **Validates: Requirements 4.1**

  - [ ]* 3.7 Write property tests for retry rules
    - Create `tests/sms-retry.property.test.js`
    - **Property 12: Retry guard**
    - **Validates: Requirements 7.1, 7.3**
    - **Property 13: Failed-segment retry**
    - **Validates: Requirements 7.2**

- [ ] 4. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 5. Implement the Status_Poller (dormant) and wire it into the server
  - [ ] 5.1 Add `STATUS`, `selectDue`, `applyStatus` and `pollStatuses` to `src/booking-sms.js`
    - Set `STATUS.smsapiph = null` so `pollStatuses` returns `{ polled: 0 }` before any request or database access
    - `selectDue` returns Segments with an ID, status `ACCEPTED`, accepted under 24 hours ago, and a row check at least 60 seconds old, with no cap
    - `pollStatuses` queries at most 5 due Segments per tick, and uses the `x-api-key` header, `redirect:'error'` and a 12-second timeout, stores final results, updates `last_status_check_at`, keeps state on failures, and saves unrecognized statuses (at most 64 characters of `[\w .-]`) in `last_unrecognized_status`
    - Scrub every logged message and stored status record
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 8.3_

  - [ ]* 5.2 Write property test for poll selection
    - Create `tests/sms-poll-select.property.test.js`
    - **Property 9: Poll selection**
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.4**

  - [ ]* 5.3 Write property test and unit tests for poll application
    - Create `tests/sms-poll-apply.test.js`, with an injected status configuration, `request` and `clock`
    - **Property 10: Poll results are applied safely**
    - **Validates: Requirements 5.3, 5.5, 5.8**
    - Unit test: with `STATUS.smsapiph === null`, no request and no query occur, and a confirmed booking stays `ACCEPTED_UNCONFIRMED`
    - Unit test: the poller sends the `x-api-key` header
    - _Requirements: 5.5, 5.6, 5.7, 5.8_

  - [ ] 5.4 Add the poll interval to `src/server.js`
    - Call `pollStatuses` every 30 seconds, guarded against overlap, `unref()`ed like the booking-expiry timer
    - _Requirements: 5.1, 5.2, 5.6_

  - [ ]* 5.5 Write property test for secret protection
    - Create `tests/sms-secrets.property.test.js`
    - **Property 14: No secrets leak**
    - Cover failure paths in `send`, `dispatch` and `pollStatuses`
    - **Validates: Requirements 8.1, 8.2, 8.3**

- [ ] 6. Update the accountant list and UI
  - [ ] 6.1 Extend the list query in `src/booking-payment.js`
    - Return `s.sent_at AS sms_sent_at` and `s.segment_status AS sms_segment_status`, keeping `segments_sent` and `segments_total`
    - Return no Provider timestamp or Provider ID
    - _Requirements: 1.2, 1.3, 4.6_

  - [ ] 6.2 Update `public/booking-payments.js`
    - Replace labels with `SMS_LABELS` from the design: "Accepted, delivery unconfirmed" (also for legacy `SENT`), "Delivered", "Delivery failed"
    - Add `manilaTime` using `Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })` and show it beside the label
    - Show "n / total messages accepted" only when `segments_total > 1`
    - Ensure the `ACCEPTED_UNCONFIRMED` cell contains neither "Sent" nor "Delivered" and has no retry control
    - Show the Retry SMS control with the duplicate-risk acknowledgment for `DELIVERY_FAILED`, as for `UNKNOWN`
    - Export `manilaTime` and the render helper so tests can load them
    - _Requirements: 1.3, 1.4, 2.3, 2.4, 2.5, 2.6, 4.6, 7.1, 7.2_

  - [ ]* 6.3 Write property test for Manila time
    - Create `tests/booking-payments-time.property.test.js`
    - **Property 2: Manila display of Sent_At**
    - Normalize whitespace (U+202F before "PM") before comparing; include the 04:03 UTC to 12:03 PM example
    - **Validates: Requirements 1.3, 1.4**

  - [ ]* 6.4 Write property test and unit tests for labels
    - Create `tests/booking-payments-labels.test.js`
    - **Property 4: Labels reflect state**
    - **Validates: Requirements 2.3, 2.4, 2.5, 2.6, 4.6**
    - Unit test: one label assertion per state
    - _Requirements: 2.3, 2.4, 2.5_

- [ ] 7. Update existing tests for the new state
  - [ ] 7.1 Change `SENT` to `ACCEPTED_UNCONFIRMED` in existing tests
    - Update the wait for status `SENT` and related assertions in `tests/booking-sms.test.js` and `tests/table-bookings.test.js`
    - Add a unit test that the send endpoint URL and headers are unchanged
    - Fix any assertions affected by per-segment dispatch
    - _Requirements: 2.1, 3.4_

- [ ] 8. Update documentation
  - [ ] 8.1 Update `docs/SMS-PROVIDER-ISSUE.md`
    - Keep existing content and add sections: timestamp defect (12:03 PM Asia/Manila shown as 8:03 PM), messages stay `pending` with an empty gateway response, requests to document the message ID field, a status endpoint with path, authentication and values, whether email and push fallback can be disabled, whether a pending message can be retried without a duplicate, the application workaround, and the Status_Endpoint discovery outcome from the design
    - Include no API key, recipient phone number or user ID
    - _Requirements: 8.4, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8_

  - [ ] 8.2 Update `docs/BOOKING-PAYMENTS.md`
    - Replace "Accepted by provider" with "Accepted, delivery unconfirmed" and describe the new states, Manila time display and dormant poller
    - _Requirements: 2.3, 5.6_

  - [ ]* 8.3 Write a test for the provider report
    - Create `tests/provider-report.test.js`
    - Assert each required section exists and the file matches no configured API key, no `+639` or `09` followed by nine digits, and no user-ID pattern
    - _Requirements: 8.4, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8_

- [ ] 9. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP
- Each task references specific requirements for traceability
- The poller ships dormant. Enabling it later means filling in the `STATUS.smsapiph` block once the Provider documents a status endpoint
- Property tests use `fast-check` with at least 100 iterations and a tag comment of the form **Feature: sms-delivery-pending-fix, Property N: title**
- Each new test file is separate so tests can run in parallel waves without file conflicts

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1", "3.1", "6.1", "8.1", "8.2"] },
    { "id": 2, "tasks": ["3.3", "2.2", "2.3", "3.2", "6.2", "8.3"] },
    { "id": 3, "tasks": ["3.4", "3.5", "3.6", "6.3", "6.4"] },
    { "id": 4, "tasks": ["5.1", "3.7"] },
    { "id": 5, "tasks": ["5.2", "5.3", "5.4", "5.5", "7.1"] }
  ]
}
```
