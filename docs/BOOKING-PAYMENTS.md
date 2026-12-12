# Booking payments and SMS handoff

## Current user requirements and behavior

- New bookings use a short 11-character reference such as `TB-A1B2C3D4`, checked for collisions before saving. Existing references and private submission keys remain valid.

- The guest page opens a visit planner asking for date, service, arrival time and party size before displaying matching tables. The monthly calendar shows live reserved-seat occupancy for the selected service: green below 40%, yellow 40–74%, red 75% or more. Closed days, past dates, insufficient capacity and dates inside the bundle notice period cannot be selected. Colors are also labeled in text.
- Owner and Manager can edit **Override → Booking settings**: weekly service opening/closing times, specific closed dates, annual closures, and a whole down-payment percentage from 0–100 (default 50). A zero percentage skips the payment hold, but the booking still requires Accounting approval. Existing bookings keep their stored deposit amounts when this setting changes. Defaults are daily lunch 11:00–14:00 and dinner 17:00–21:00, closed annually on December 25 and January 1. `config/booking-schedule.json` seeds `booking_settings` once; dashboard changes are stored in PostgreSQL, audited and protected against concurrent overwrites. Guest availability and creation use that same saved schedule. Changes govern new bookings and do not cancel existing reservations. Arrival times must fall within the chosen service hours; they remain informational rather than independent time slots.

- Tables and rooms are shared by seat count for each date and Lunch/Dinner service. Every active party reserves only its assigned seats. Spare seats remain bookable, including seats left by a bundle. Held, submitted, confirmed and seated parties all consume seats; cancelling, expiry, decline or completion release only that party’s allocation. Creation locks table rows in a transaction before checking capacity.
- New guest and waiter-created bookings require a local **arrival time** (`HH:mm`, Cebu (UTC+8)). The waiter sees every party and its arrival time on the table and in separate booking details/actions. Accounting, guest payment details and confirmation SMS also include the time. Arrival time is informational: it does not create overlapping time slots or automatically free seats. Existing bookings have no arrival time until recorded; the UI shows “Not provided.”
- Migration replaces the single-booking-per-table index with per-booking `reserved_seats`, allocating legacy bundle party counts across their tables. Existing bookings and payment states are preserved.

- Actual party size of 4 or more requires a down payment, including bundles. Parties of 1–3 need no deposit but enter SUBMITTED pending Accounting approval. Existing bookings remain valid.
- Price per guest is **₱549 Monday–Friday**, **₱599 Saturday–Sunday**, based on the reservation date. The required deposit defaults to **50% of the entire party total**, using the saved percentage from Booking settings for new bookings; spare seats do not add charges. A 4-person weekday booking totals ₱2,196 and requires ₱1,098; a 5-person weekend booking totals ₱2,995 and requires ₱1,497.50. Rate, total and deposit are stored at creation. Submission and confirmation reject underpayment; submission also rejects amounts above the booking total. No holiday or child-discount pricing was requested.
- Creation reserves the selected tables/rooms for **30 minutes**, using a PostgreSQL deadline. All bundle members share the deadline and payment state.
- `AWAITING` holds automatically become `EXPIRED` / `CANCELLED` after the deadline. A 15-second server task cleans them up; availability and creation also expire stale holds before checking seats. This works after restarts and does not rely on the guest's browser clock. Retrying creation with the same submission key does not extend the deadline.
- The payment dialog opens immediately after a held booking, with the deposit, countdown, payment reference and amount fields. Guests can reopen it using **Open booking payment**; the same browser restores it after refresh.
- Before the deadline, the guest submits the payment reference and amount in PHP. This changes the entire bundle to `SUBMITTED`, keeping seats reserved pending Accounting review. This is a **payment claim**, not proof of successful collection. Submissions after expiry cannot restore the reservation.
- Only the `ACCOUNTANT` role may confirm or decline a submitted payment, in **Booking payments → Booking down payments**. The accountant must check the payment account before confirming. Confirmation changes the group to `CONFIRMED`, records the reviewer and audit entry, and queues one SMS. Declining releases every seat. Waiters cannot seat an unconfirmed hold.
- Guest access to payment status/submission requires both booking reference and the random original submission key. These are saved locally by the guest UI to resume after refresh. Do not expose keys in public availability, URLs or staff listings. Public availability contains no customer contact details.
- Duplicate payment references and repeated confirmations cannot create duplicate reservations or SMS queue records. The current staff API still uses the app's existing station headers; it is not a new authenticated-login system.

- Guests select GCash, Card, or Gift Coupon when booking. The method is saved for every table in a bundle and shown in guest payment details and Accounting review. Payment submission requires a supported method; older holds can select one before submitting. Existing records without a method show “Not provided.” Selecting a method is required for all new bookings and does not collect funds or confirm payment. No-deposit bookings enter the same Accounting inbox with amount zero; only Accounting approval confirms new reservations.

## Payment collection remains unconnected

The payment-gateway provider and restaurant payment account/instructions remain unspecified. No money is collected by this code. The guest payment form displays the calculated deposit and records a reference and amount for manual verification; online checkout remains unconnected. The restaurant must supply its actual payment instructions. Do not interpret a hold or submitted reference as a paid/confirmed booking.

`src/booking-payment.js` now implements expiry, submission and Accounting review; the old always-false `hasVerifiedDownPayment` placeholder has been replaced by the requested workflow. A future payment-gateway checkout belongs between hold creation and submission. Verify signed callbacks, amount/currency and booking linkage on the server. Preserve deadline enforcement and handle payments arriving after expiry with reconciliation/refunds; never reclaim an already-released slot from another guest. Never accept a browser `paid` flag.

## SMS connector and key fields

**User preference: booking confirmations must use SMS only, with no email or push notifications.** The app calls only the SMS endpoint and implements no booking email or push sender. SMS API PH's current quickstart explicitly describes automatic email/push fallback on that endpoint and documents no switch to disable it. SMS-only delivery therefore cannot be guaranteed with this provider until an SMS-only endpoint or account setting is confirmed. Do not invent request flags or claim provider fallback has been disabled. Preserve the user's SMS-only preference in future integrations.

`src/booking-sms.js` exports `send({phone,message,idempotencyKey})`. Selectable adapters are implemented for **SMS API PH**, **Semaphore**, **PhilSMS** and **Twilio**. Missing/unknown provider configuration returns `{configured:false}`. “Every SMS provider” cannot use a universal key or request format: further providers need an adapter. The selected provider must match the credentials. Philippine mobile numbers are normalized; they do not select the SMS platform based on the mobile carrier.

Blank fields are available in the ignored local `.env`:

```dotenv
BOOKING_SMS_PROVIDER=
BOOKING_SMS_API_KEY=
BOOKING_SMS_SENDER_ID=
BOOKING_SMS_ACCOUNT_SID=
BOOKING_SMS_API_SECRET=
BOOKING_SMS_AUTH_TOKEN=
```

Set `BOOKING_SMS_PROVIDER` to `smsapiph`, `semaphore`, `philsms` or `twilio`. Semaphore uses the API key and optional registered sender ID. PhilSMS needs the API token and sender ID. Twilio needs its Account SID, sender, and either API key SID + API secret or Account SID + auth token. The provider selector is set locally to `smsapiph`; the existing API key is preserved without displaying it. Restart the local servers after changing configuration.

Do not print keys or commit `.env`. No actual SMS has been sent during implementation/testing. The adapter normalizes Philippine numbers to `+639...` (or `639...` where required), sends credentials only to fixed official HTTPS endpoints, forbids redirects, and bounds the request time. Configuration is not validated by sending a live test.

For the user-supplied **SMS API PH** endpoint, use:

```dotenv
BOOKING_SMS_PROVIDER=smsapiph
BOOKING_SMS_API_KEY=your_private_key
```

The sender ID, Account SID, API secret and Auth Token are unused by this adapter and may stay blank. It sends JSON `{recipient:'+639…',message:'…'}` to `https://smsapiph.onrender.com/api/v1/send/sms` with an `x-api-key` header, following the request supplied by the user. No email or push request is made by this app; any fallback belongs to the provider. API credentials stay on the server.

The [provider documentation](https://smsapiph.netlify.app/documentation#quickstart) confirms the endpoint, JSON fields and key header. Its [FAQ](https://smsapiph.netlify.app/documentation#faqs) limits each SMS to **160 characters** and lists **6 SMS requests per minute**. Longer notifications are split into numbered independent messages, each at most 160 Unicode characters, preserving all booking details. Each part consumes a separate API request.

The provider frontend checks `success`; its quickstart still does not show a successful send response or guarantee a message ID. Require HTTP success and JSON `success:true` without an error. SMS API PH acceptance leaves `provider_id` empty. Accounting displays **Accepted by provider**, which does not assert delivery to a phone or a particular fallback channel.

The queue stores the exact `segments`, `segments_sent`, `sms_provider` and a safe `last_error`. Each accepted part is recorded before sending the next. A retry resumes the first unaccepted part without repeating acknowledged parts. Changing providers after partial acceptance requires reconciliation. HTTP 400/401/403/413/422/429 responses become **FAILED** with an actionable error and **Retry SMS**. Rate-limit rejections require waiting before retrying; there is no automatic retry. Timeouts, 5xx responses and unreadable/unrecognized responses remain **UNKNOWN** because the provider may already have processed them. Raw provider responses and API keys are not stored in errors.

Accounting may retry UNKNOWN after a warning acknowledges possible duplicate delivery; the API requires `retryUncertain:true`. Inspect provider history first. Retry rejects already-accepted, actively-sending, cancelled or unconfirmed bookings. No test SMS was sent to a real recipient during this fix.

Official API references used for the other adapters: [Semaphore](https://semaphore.co/docs), [PhilSMS](https://app.philsms.com/developers/documentation), [Twilio messages](https://www.twilio.com/docs/messaging/api/message-resource) and [Twilio authentication](https://www.twilio.com/docs/messaging/api).

`booking_sms` is a durable queue with one row per parent booking. Confirmation queues a message in the same transaction as payment confirmation. Dispatch happens after the HTTP response, on a separate database session, outside the booking write lock. Successful provider acceptance returns `{configured:true,providerId:'...'}`, or `{configured:true,accepted:true}` for SMS API PH without a documented ID; only then is the row marked `SENT`. This means provider acceptance, not proven handset delivery. Wire a delivery receipt callback if delivery verification is needed.

Without a provider, the queue shows `NOT_CONFIGURED` in Accounting. A claimed row is `SENDING`. Reconcile `SENDING` after a crash before manual recovery. Startup does not automatically resend uncertain messages. Pending, unconfigured and rejected messages remain available for explicit retry; UNKNOWN additionally requires the duplicate-risk acknowledgment described above.

## Message format

`src/booking-payment.js` builds the message from the stored parent and every reserved table/room:

> Thank you Ana for booking November 19, 2026, Lunch at 12:30 PM at Tong Seafood Buffet. Your booking for 50 guests is confirmed (bundle booking): Long table 1 (8 reserved seats of 8); …; Air-conditioned room · 15 guests (14 reserved seats of 15). Total: 50 seats. Reference: TB-….

It includes name, date/service, the supplied arrival time, guest count, all actual tables/rooms, each reserved allocation and capacity, and total reserved seats. Legacy bookings without an arrival time omit the time in SMS. SMS API PH splits longer notifications into numbered messages as described above. Other adapters retain their provider's length and encoding behavior.

## Main files and checks

- `src/table-bookings.js`: additive migration, 30-minute hold creation, bundle allocation, seating guard.
- `src/booking-payment.js`: expiry, guest status/submission, Accounting review and SMS text.
- `src/booking-sms.js`: durable dispatch and selectable provider adapters (live delivery untested).
- `src/server.js`: guest/accountant routes, review audit, post-response dispatch, expiry timer.
- `public/booking-payments.js`: countdown/resume/payment submission and Accounting review UI.
- `public/table-bookings.js`: hold creation and held/review table states.
- `tests/table-bookings.test.js`: deadline/retry/expiry, bundle release, authorization, submission, duplicate references, confirmation, rejection and mocked SMS behavior.

Test with disposable PostgreSQL only. Do not publish test snapshots or send real SMS during tests.
