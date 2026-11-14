# Account access verification

Automated checks use disposable PostgreSQL databases, never the shared development dataset.

Implemented flows:

- Owner resets a non-Owner account from Add People. The generated password is displayed once, removed from the dialog on close, and never saved in retries, browser storage, or audit details.
- Reset immediately revokes that account's sessions. Temporary credentials require choosing a new password before operational APIs or the workspace can be used.
- Existing 12-hour expiration remains unchanged. There is no login history or expiry-warning feature.

Verified in automated tests and a Chromium browser:

- Reset authorization, invalid and missing accounts, required-change enforcement, password matching and rejection of temporary-password reuse.
- Concurrent/newer reset protection, session rotation, reset-session revocation.
- End-to-end Owner reset, staff login, mandatory change, and workspace entry.
- Form labels in the accessibility tree, new-password autofill attributes, and layouts at 412×915, 390×844, 320×568, 390×360, and 320×320.

## Physical-device checklist — pending

No physical Android or iPhone was connected. Chromium screen emulation does not verify Safari, a real virtual keyboard, a password manager, TalkBack, or VoiceOver.

Run on Android Chrome and iPhone Safari using a development HTTPS endpoint reachable from the phone:

1. Record phone model, OS version, and browser version.
2. Sign in using the device password manager. Confirm the username is not capitalized or autocorrected.
3. Reset a test staff account from Owner's Add People screen. Dismiss the temporary-password dialog and confirm its field is cleared.
4. Sign in as staff with the temporary password. Reload before changing it; the workspace must remain unavailable.
5. Focus each new-password field with the virtual keyboard open. Both fields, errors, and Save Password & Continue must stay usable in portrait and landscape. Check keyboard Next/Go actions and rotation.
6. Try mismatched passwords and the temporary password again; both must be rejected. Use the password manager's generated password, save it, and verify subsequent autofill.
7. With TalkBack/VoiceOver, verify field labels, password-error announcements, dialog titles, button names, and logical focus order. Close each dialog and verify focus returns to its opener. Also test a hardware keyboard with Tab, Shift+Tab and Escape.
8. Repeat at larger system text sizes and with reduced motion enabled. Record any clipping, hidden controls, or unexpected scrolling.
