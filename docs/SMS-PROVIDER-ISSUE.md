# SMS API PH support report

Please investigate a pending SMS and an apparently incorrect timestamp. No API keys, recipient numbers or user IDs are included here.

- Message ID: `zEB-ixFL57D5LESXl9uOX`
- Endpoint: `POST https://smsapiph.onrender.com/api/v1/send/sms`
- Request contained a Philippine mobile recipient and a 141-character ASCII demo message.
- Send response: HTTP 200, `success: true`.
- Latest status check: November 16, 2026, 04:42 UTC / 12:42 PM Asia/Manila.
- Provider HTTP Date header: `Mon, 16 Nov 2026 04:42:59 GMT`.
- Message `createdAt` and `updatedAt`: `2026-11-16T12:03:41.069Z`, which is in the future relative to the status check.
- Dashboard displays this as November 16, 2026, 8:03 PM in Asia/Manila.
- Status remains `pending`; no gateway response or delivery acknowledgment is exposed.

The timestamp appears to contain Manila local time labeled as UTC. Please verify the timestamp-generation code, store a real UTC instant, and let the dashboard convert it for display. The HTTP Date header itself is consistent with current UTC. Do not assume the timestamp problem explains the delivery delay without checking the worker and gateway logs.

Please trace the message through the delivery queue and SMS gateway, provide the delivery result or failure reason, and confirm whether an existing pending message can be retried without creating a duplicate.

The customer requires SMS only. Please also confirm whether this endpoint or an account setting can disable email and push fallback. The published quickstart describes automatic fallback but does not document a disabling parameter.

No resend or provider-side change was performed while investigating this issue.
