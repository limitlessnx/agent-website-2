# Universal onboarding stabilization — PR #477

The release keeps one owner authentication/provisioning path for all 13 supported
industries. Industry determines the existing workspace experience, not separate
authentication or billing. Optional setup remains editable after dashboard access.

## Corrections

- Email registration and recovery use the existing server Supabase client with
  PKCE and explicit callbacks. Signed setup intent survives confirmation and
  interrupted sign-in; an invitation never becomes an owner trial implicitly.
- Workspace creation and first Basic trial allocation now share a transaction.
  A paused, zero-credit free wallet receives its first 250-credit trial grant;
  retries preserve spent credits and existing paid subscriptions.
- Searchable industry selection, visible 16px inputs, 44px controls, a collapsed
  setup checklist and saved-data progress preserve the existing Fluxknight UI.
  Mobile Leo has a visible Close control and document-level Escape handling.
- A private owner Maia preview uses saved business facts, the existing model
  catalogue and credit reservation system. It has no action tools, customer data
  or external communication channels. Stable request IDs replay cached results.
- Recurring plan provisioning verifies provider currency, amount, monthly interval
  and active status before persisting IDs. Initial paid activation now commits
  subscription, wallet, checkout receipt and audit together. It supports a free
  workspace as well as conversion of a Basic trial. Existing active paid contracts
  require a reviewed plan change to avoid creating a second recurring charge.

## Production database

Applied versions: `20261128151439_atomic_owner_trial_activation` and
`20261128203626_initial_paid_checkout_activation`. Both were tested with PGlite
and independent PostgreSQL 17 connections before application. The existing
provisioning function remains unchanged. New RPCs are security invoker with
execution granted only to `service_role`; anonymous/authenticated execution is
revoked. Applied versions are recorded in the production migration snapshot.

Production-schema synthetic checks were rolled back: all 13 trial industries,
250-credit first allocation, concurrent retries, paid preservation, and initial
2500-credit Basic paid allocation with replay preserving a spent balance of 2137.
These SQL checks used synthetic trusted proof; they are not real provider payment
acceptance and did not charge a card.

## Verified recurring mappings

| Plan | NGN monthly / provider ID | USD monthly / provider ID |
| --- | --- | --- |
| Basic | 50,000 / 174805 | 200 / 174806 |
| Plus | 100,000 / 174807 | 350 / 174808 |
| Business | 250,000 / 174809 | 700 / 174810 |

All six provider plans were retrieved and verified. Six real secure checkout
initializations passed with these exact amounts. No payment was submitted.
Business+ and Enterprise remain custom. The conflicting legacy Starter/Plus
75,000 entry remains available to its existing subscriptions but is no longer
advertised as the public Plus plan; its price and historical records are retained.

## Funnel evidence

Reuse `audit_logs`, `checkout_sessions` and existing billing events:

| Stage | Authoritative evidence |
| --- | --- |
| Registration submitted / account created | `onboarding.registration_started`, `onboarding.account_created` after successful provider registration |
| Email verified | `onboarding.email_verified` after verified callback or sign-in |
| Organization created | Existing provisioning audit and organization creation timestamp |
| Trial activated | Existing trial subscription, wallet and trial grant ledger |
| Dashboard accessed | Owner-only `onboarding.dashboard_accessed` |
| Setup started / completed | `onboarding.business_setup_started`, `onboarding.business_setup_completed`; completion requires persisted submitted status |
| Maia tested | `onboarding.maia_tested` only after a successful private model response |
| Checkout initiated / payment successful | Stored checkout status, provider reference and verified webhook/callback |
| Subscription activated | `billing.subscription_activated` committed atomically with subscription and wallet |

Milestones record first occurrence without form contents, names, email addresses
or credentials. Registration before a successful submission and anonymous form
abandonment are not currently measured. Provider/auth failure messages and failed
checkout states remain available through existing operational logs; the release
does not invent conversion counts for missing evidence.

## Acceptance boundary

Synthetic browser fixtures cover Chromium at 320/360/390/430/768/1024/1440px and
WebKit at 390/430px. Existing dashboard/Leo/tenant tests retain their assertions
and visual thresholds. Browser fixtures do not establish live Google consent,
email round-trip or real payment completion.

A real test owner verified email, signed in and concurrently submitted workspace
creation twice. Both requests returned the same Beauty organization, one trial
and 250 credits. Authenticated dashboard HTML showed the correct organization,
industry modules, wallet and checklist. No customer channels were activated.

The live Supabase email link still encodes the old Vercel site root instead of
the requested production callback. The project Auth URL Configuration must have
Site URL `https://fluxknight.space` and the permitted redirect
`https://fluxknight.space/auth/**` (preserving existing approved entries). Connected
database tools cannot edit that Auth setting. A fresh email round-trip and Google
consent acceptance remain release acceptance requirements after it is corrected.

Official contracts:
[Supabase redirects](https://supabase.com/docs/guides/auth/redirect-urls),
[Flutterwave recurring plans](https://developer.flutterwave.com/docs/recurring-payments/payment-plans),
[subscription lookup](https://developer.flutterwave.com/api/subscriptions/get-all-subscriptions).
