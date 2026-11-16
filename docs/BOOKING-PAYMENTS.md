# Booking payments and SMS handoff

## Current user requirements and behavior

- Actual party size of 4 or more requires a down payment, including bundles. Parties of 1–3 book immediately. Existing bookings remain valid.
- Price per guest is **₱549 Monday–Friday**, **₱599 Saturday–Sunday**, based on the reservation date. The required deposit is **50% of the entire party total**; spare seats do not add charges. A 4-person weekday booking totals ₱2,196 and requires ₱1,098; a 5-person weekend booking totals ₱2,995 and requires ₱1,497.50. Rate, total and deposit are stored at creation. Submission and confirmation reject underpayment; submission also rejects amounts above the booking total. No holiday or child-discount pricing was requested.
- Creation reserves the selected tables/rooms for **30 minutes**, using a PostgreSQL deadline. All bundle members share the deadline and payment state.
- `AWAITING` holds automatically become `EXPIRED` / `CANCELLED` after the deadline. A 15-second server task cleans them up; availability and creation also expire stale holds before checking seats. This works after restarts and does not rely on the guest's browser clock. Retrying creation with the same submission key does not extend the deadline.
- Before the deadline, the guest submits the payment reference and amount in PHP. This changes the entire bundle to `SUBMITTED`, keeping seats reserved pending Accounting review. This is a **payment claim**, not proof of successful collection. Submissions after expiry cannot restore the reservation.
- Only the `ACCOUNTANT` role may confirm or decline a submitted payment, in **Payments → Booking down payments**. The accountant must check the payment account before confirming. Confirmation changes the group to `CONFIRMED`, records the reviewer and audit entry, and queues one SMS. Declining releases every seat. Waiters cannot seat an unconfirmed hold.
- Guest access to payment status/submission requires both booking reference and the random original submission key. These are saved locally by the guest UI to resume after refresh. Do not expose keys in public availability, URLs or staff listings. Public availability contains no customer contact details.
- Duplicate payment references and repeated confirmations cannot create duplicate reservations or SMS queue records. The current staff API still uses the app's existing station headers; it is not a new authenticated-login system.

## Payment collection remains unconnected

The payment-gateway provider and restaurant payment account/instructions remain unspecified. No money is collected by this code. The guest payment form displays the calculated 50% deposit and records a reference and amount for manual verification; online checkout remains unconnected. The restaurant must supply its actual payment instructions. Do not interpret a hold or submitted reference as a paid/confirmed booking.

`src/booking-payment.js` now implements expiry, submission and Accounting review; the old always-false `hasVerifiedDownPayment` placeholder has been replaced by the requested workflow. A future payment-gateway checkout belongs between hold creation and submission. Verify signed callbacks, amount/currency and booking linkage on the server. Preserve deadline enforcement and handle payments arriving after expiry with reconciliation/refunds; never reclaim an already-released slot from another guest. Never accept a browser `paid` flag.

## SMS connector and key fields

`src/booking-sms.js` exports `send({phone,message,idempotencyKey})`. Selectable adapters are implemented for **Semaphore**, **PhilSMS** and **Twilio**. Missing/unknown provider configuration returns `{configured:false}`. “Every SMS provider” cannot use a universal key or request format: further providers need an adapter. The selected provider must match the credentials. Philippine mobile numbers are normalized; they do not select the SMS platform based on the mobile carrier.

Blank fields are available in the ignored local `.env`:

```dotenv
BOOKING_SMS_PROVIDER=
BOOKING_SMS_API_KEY=
BOOKING_SMS_SENDER_ID=
BOOKING_SMS_ACCOUNT_SID=
BOOKING_SMS_API_SECRET=
BOOKING_SMS_AUTH_TOKEN=
```

Set `BOOKING_SMS_PROVIDER` to `semaphore`, `philsms` or `twilio`. Semaphore uses the API key and optional registered sender ID. PhilSMS needs the API token and sender ID. Twilio needs its Account SID, sender, and either API key SID + API secret or Account SID + auth token. Blank fields have been added to the ignored local `.env`; no secrets were entered. Restart the local servers after changing configuration.

Do not print keys or commit `.env`. No actual SMS has been sent during implementation/testing. The adapter normalizes Philippine numbers to `+639...` (or `639...` where required), sends credentials only to fixed official HTTPS endpoints, forbids redirects, and bounds the request time. Configuration is not validated by sending a live test.

Official API references used for the adapters: [Semaphore](https://semaphore.co/docs), [PhilSMS](https://app.philsms.com/developers/documentation), [Twilio messages](https://www.twilio.com/docs/messaging/api/message-resource) and [Twilio authentication](https://www.twilio.com/docs/messaging/api).

`booking_sms` is a durable queue with one row per parent booking. Confirmation queues a message in the same transaction as payment confirmation. Dispatch happens after the HTTP response, on a separate database session, outside the booking write lock. Successful provider acceptance must return `{configured:true,providerId:'...'}`; only then is the row marked `SENT`. This means provider acceptance, not proven handset delivery. Wire a delivery receipt callback if delivery verification is needed.

Without a provider, the queue shows `NOT_CONFIGURED` in Accounting. `Retry SMS` can retry `PENDING` or `NOT_CONFIGURED` after integration. A claimed row is `SENDING`; an exception or uncertain provider acknowledgment becomes `UNKNOWN`. Do not blindly retry `SENDING` after a crash or `UNKNOWN`: reconcile with the provider and its idempotency support first, to avoid sending twice. Startup does not automatically resend these uncertain rows. Pending messages are retained for explicit retry.

## Message format

`src/booking-payment.js` builds the message from the stored parent and every reserved table/room:

> Thank you Ana for booking November 19, 2026, Lunch at Tong Seafood Buffet. Your booking for 50 guests is confirmed (bundle booking): Long table 1 (8 seats); …; Air-conditioned room · 15 guests (15 seats). Total: 51 seats. Reference: TB-….

It includes name, date/service, guest count, all actual tables/rooms, each capacity and total seats. The current booking model captures Lunch/Dinner, not an exact arrival hour; do not invent a clock time. Messages for bundles may require multiple SMS segments; check the selected provider's length/encoding support and billing before integration.

## Main files and checks

- `src/table-bookings.js`: additive migration, 30-minute hold creation, bundle allocation, seating guard.
- `src/booking-payment.js`: expiry, guest status/submission, Accounting review and SMS text.
- `src/booking-sms.js`: durable dispatch and selectable provider adapters (credentials unconfigured).
- `src/server.js`: guest/accountant routes, review audit, post-response dispatch, expiry timer.
- `public/booking-payments.js`: countdown/resume/payment submission and Accounting review UI.
- `public/table-bookings.js`: hold creation and held/review table states.
- `tests/table-bookings.test.js`: deadline/retry/expiry, bundle release, authorization, submission, duplicate references, confirmation, rejection and mocked SMS behavior.

Test with disposable PostgreSQL only. Do not publish test snapshots or send real SMS during tests.
