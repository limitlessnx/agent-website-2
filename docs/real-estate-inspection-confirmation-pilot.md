# Maia inspection confirmation pilot

This PR ships **no change to production** until promoted. Leave the pilot disabled unless Meta billing is clear and an explicitly authorized test contact, fresh in-app booking and active Meta reply window are verified. Do not use an old customer booking. This pilot does not send WhatsApp templates, does not enable campaigns, and does not send reschedule/cancel notifications or change Calendar bookings.

The authenticated inspection cron checks the following server-only settings. All are required; expiry must be in the next hour. Set expiry and the three exact IDs before setting the switch; clear the switch and the IDs after the test.

- `MAIA_INSPECTION_CONFIRMATION_ORG_ID`
- `MAIA_INSPECTION_CONFIRMATION_INSPECTION_ID`
- `MAIA_INSPECTION_CONFIRMATION_CUSTOMER_ID`
- `MAIA_INSPECTION_CONFIRMATION_EXPIRES_AT` (ISO timestamp)
- `MAIA_INSPECTION_CONFIRMATION_PILOT=enabled`

Review migrations against the live ledger before deploying them. With the pilot still disabled, verify the booking creates a single held confirmation, then independently verify the selected contact has a completed, recent Meta inbound event on the same business sender. The cron refuses ambiguous inbound evidence, blocked workspaces, or suppression flags. Use one authorized invocation after setup. Record the attempt ID and check the provider receipt separately; acceptance or sent is not delivery. Compare the real received message with the exact confirmed booking and ensure a second invocation cannot submit again. If Meta rejects or leaves an ambiguous result, preserve the record and reconcile with the provider rather than replaying it.
