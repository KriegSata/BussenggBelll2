# Requirements Document

## Introduction

Booking confirmation SMS messages sent through SMS API PH remain "pending" with an empty gateway response, and a message sent at 12:03 PM appears as 8:03 PM. The provider returns `createdAt` and `updatedAt` values that contain Manila local time labeled as UTC. The current Booking_SMS_Service marks a booking SMS as `SENT` as soon as the provider acknowledges submission, which the accountant view presents as confirmed delivery. The service also discards any provider message ID because the provider's quickstart does not document one.

This feature makes the application report delivery state truthfully and independently of provider timestamps. The Booking_SMS_Service will capture provider message IDs from the send response, including one ID per segment of a multi-segment message. It will poll the provider for status when a status endpoint exists, and otherwise report "accepted, delivery unconfirmed". It will add new delivery states through a database migration, keep the existing send endpoint, and update `docs/SMS-PROVIDER-ISSUE.md` as a report to the provider.

## Glossary

- **Booking_SMS_Service**: The server module in `src/booking-sms.js` that sends booking confirmation SMS messages and records their state in the `booking_sms` table.
- **Provider**: SMS API PH, reached at `https://smsapiph.onrender.com`.
- **Send_Endpoint**: `POST https://smsapiph.onrender.com/api/v1/send/sms`.
- **Status_Endpoint**: A Provider endpoint that returns the delivery status of a message ID. The path is not documented and is discovered during design.
- **Provider_Message_ID**: The identifier the Provider returns in the Send_Endpoint response for one submitted message.
- **Segment**: One message submitted to the Provider. A booking message longer than 160 characters is split into multiple Segments.
- **Sent_At**: The `sent_at` timestamp that the Booking_SMS_Service records from the application server clock when the Provider accepts a Segment.
- **Provider_Timestamp**: The `createdAt` or `updatedAt` value returned by the Provider.
- **Delivery_State**: The value of `booking_sms.status`.
- **Accepted_Unconfirmed**: A new Delivery_State meaning the Provider accepted every Segment and no delivery confirmation is available.
- **Delivered**: A new Delivery_State meaning the Provider reported delivery of every Segment.
- **Delivery_Failed**: A new Delivery_State meaning the Provider reported that at least one Segment failed delivery after acceptance.
- **Status_Poller**: The component of the Booking_SMS_Service that queries the Status_Endpoint for Segments awaiting confirmation.
- **Accountant_View**: The booking payments screen in `public/booking-payments.js` that displays SMS state.
- **Migration**: A database change applied through the project's existing migration mechanism that is safe to run more than once.
- **Provider_Report**: The document `docs/SMS-PROVIDER-ISSUE.md`.
- **Sensitive_Data**: API keys and recipient phone numbers.

## Requirements

### Requirement 1: Provider-independent send time

**User Story:** As an accountant, I want SMS times to reflect when the application sent the message, so that a message sent at 12:03 PM is not shown as 8:03 PM.

#### Acceptance Criteria

1. WHEN the Provider accepts a Segment, THE Booking_SMS_Service SHALL record Sent_At from the application server clock.
2. THE Booking_SMS_Service SHALL exclude Provider_Timestamp values from every stored or displayed SMS time.
3. THE Accountant_View SHALL display Sent_At in the Asia/Manila time zone.
4. WHEN a message is accepted at 04:03 UTC, THE Accountant_View SHALL display 12:03 PM.

### Requirement 2: Truthful delivery state

**User Story:** As an accountant, I want the screen to stop claiming delivery when only submission is confirmed, so that I know which customers may not have received their SMS.

#### Acceptance Criteria

1. WHEN the Provider accepts every Segment and no delivery confirmation exists, THE Booking_SMS_Service SHALL set the Delivery_State to Accepted_Unconfirmed.
2. THE Booking_SMS_Service SHALL set the Delivery_State to Delivered only WHEN the Provider reports delivery of every Segment.
3. THE Accountant_View SHALL display the label "Accepted, delivery unconfirmed" for the Accepted_Unconfirmed state.
4. THE Accountant_View SHALL display the label "Delivered" for the Delivered state.
5. THE Accountant_View SHALL display the label "Delivery failed" for the Delivery_Failed state.
6. THE Accountant_View SHALL exclude the labels "Sent" and "Delivered" from any booking whose Delivery_State is Accepted_Unconfirmed.

### Requirement 3: Provider message ID capture

**User Story:** As an operator, I want the Provider message ID captured from the send response, so that each message can be traced and its status checked.

#### Acceptance Criteria

1. WHEN the Send_Endpoint returns HTTP 200 with `success` equal to true, THE Booking_SMS_Service SHALL extract the Provider_Message_ID from the response body.
2. WHEN the Booking_SMS_Service extracts a Provider_Message_ID, THE Booking_SMS_Service SHALL store the Provider_Message_ID before recording the Segment as accepted.
3. IF the Send_Endpoint returns HTTP 200 with `success` equal to true and the response contains no Provider_Message_ID, THEN THE Booking_SMS_Service SHALL record the Segment as accepted without an ID and set the Delivery_State to Accepted_Unconfirmed.
4. THE Booking_SMS_Service SHALL keep the Send_Endpoint as `https://smsapiph.onrender.com/api/v1/send/sms`.

### Requirement 4: Multi-segment messages

**User Story:** As an operator, I want multi-segment messages tracked per segment, so that a partial failure of a long message is visible.

#### Acceptance Criteria

1. WHEN a booking message exceeds 160 characters, THE Booking_SMS_Service SHALL split the message into Segments of at most 160 characters each.
2. THE Booking_SMS_Service SHALL store one Provider_Message_ID per accepted Segment, in Segment order.
3. WHEN the Booking_SMS_Service resumes after a partial acceptance, THE Booking_SMS_Service SHALL submit only the Segments that have no stored acceptance.
4. WHILE any Segment has no delivery result, THE Booking_SMS_Service SHALL keep the Delivery_State at Accepted_Unconfirmed.
5. IF the Provider reports failure for any Segment, THEN THE Booking_SMS_Service SHALL set the Delivery_State to Delivery_Failed.
6. THE Accountant_View SHALL display the number of Segments accepted out of the total Segments for messages with more than one Segment.

### Requirement 5: Provider status polling

**User Story:** As an accountant, I want delivery status checked with the Provider, so that confirmed deliveries and failures appear without manual lookup.

#### Acceptance Criteria

1. WHEN the design discovers a Status_Endpoint, THE Status_Poller SHALL query the Status_Endpoint for each stored Provider_Message_ID whose Segment has no final result.
2. WHILE a Segment has no final result, THE Status_Poller SHALL query the Status_Endpoint at an interval of at least 60 seconds per Provider_Message_ID.
3. WHEN the Provider reports a final status for a Segment, THE Status_Poller SHALL store that status and stop querying that Provider_Message_ID.
4. WHEN a Segment has no final result 24 hours after Sent_At, THE Status_Poller SHALL stop querying that Provider_Message_ID and leave the Delivery_State at Accepted_Unconfirmed.
5. IF a Status_Endpoint query fails or times out, THEN THE Status_Poller SHALL retain the previous Delivery_State and query again at the next interval.
6. IF no Status_Endpoint exists, THEN THE Booking_SMS_Service SHALL operate without the Status_Poller and keep every accepted booking at Accepted_Unconfirmed.
7. THE Status_Poller SHALL authenticate to the Status_Endpoint with the same credential configuration as the Send_Endpoint.
8. WHEN the Status_Endpoint returns a status value outside the set the application recognizes, THE Status_Poller SHALL retain the previous Delivery_State and record the unrecognized status value.

### Requirement 6: Delivery data migration

**User Story:** As a developer, I want a safe database migration for the new delivery data, so that existing bookings keep working after deployment.

#### Acceptance Criteria

1. THE Migration SHALL add storage for the list of Provider_Message_IDs, the per-Segment status, and the time of the last status check on the `booking_sms` table.
2. THE Migration SHALL support the Delivery_State values Accepted_Unconfirmed, Delivered, and Delivery_Failed in addition to the existing values.
3. WHEN the Migration runs against a database that already contains `booking_sms` rows, THE Migration SHALL preserve every existing row.
4. WHEN a row has Delivery_State `SENT` and was accepted by the Provider, THE Migration SHALL convert the Delivery_State to Accepted_Unconfirmed.
5. WHEN the Migration runs a second time, THE Migration SHALL complete without error and without changing data.
6. THE Migration SHALL copy an existing single `provider_id` value into the new list of Provider_Message_IDs.

### Requirement 7: Safe retry rules

**User Story:** As an accountant, I want retry rules to remain safe with the new states, so that customers do not receive duplicate SMS messages.

#### Acceptance Criteria

1. WHILE the Delivery_State is Accepted_Unconfirmed or Delivered, THE Booking_SMS_Service SHALL reject a retry request.
2. WHEN the Delivery_State is Delivery_Failed and the accountant requests a retry with duplicate-message risk acknowledged, THE Booking_SMS_Service SHALL queue the failed Segments for resubmission.
3. IF a retry is requested without duplicate-message risk acknowledged for a Delivery_State that may have reached the customer, THEN THE Booking_SMS_Service SHALL reject the retry with a message that names the duplicate-message risk.

### Requirement 8: Sensitive data protection

**User Story:** As an owner, I want secrets and customer numbers kept out of logs, so that diagnostics do not expose private data.

#### Acceptance Criteria

1. THE Booking_SMS_Service SHALL exclude API keys from every log entry, error message, stored `last_error` value, and API response.
2. THE Booking_SMS_Service SHALL exclude recipient phone numbers from every log entry, error message, and stored `last_error` value.
3. THE Status_Poller SHALL exclude API keys and recipient phone numbers from every log entry, error message, and stored status record.
4. THE Provider_Report SHALL exclude API keys, recipient phone numbers, and user IDs.

### Requirement 9: Provider report

**User Story:** As an operator, I want the provider report updated with current findings, so that SMS API PH support can fix the timestamp and delivery problems.

#### Acceptance Criteria

1. THE Provider_Report SHALL describe the timestamp defect: the Provider_Timestamp for a message sent at 12:03 PM Asia/Manila is labeled UTC and displays as 8:03 PM.
2. THE Provider_Report SHALL state that messages remain `pending` with an empty gateway response.
3. THE Provider_Report SHALL ask the Provider to document the message ID field in the Send_Endpoint response.
4. THE Provider_Report SHALL ask the Provider to document a status endpoint, its path, and its status values.
5. THE Provider_Report SHALL ask whether the Send_Endpoint or an account setting can disable email and push fallback.
6. THE Provider_Report SHALL ask whether a pending message can be retried without creating a duplicate.
7. THE Provider_Report SHALL list the application-side workaround: use of Sent_At from the application clock and the Accepted_Unconfirmed label.
8. THE Provider_Report SHALL state the Status_Endpoint discovery outcome after the design phase determines it.
