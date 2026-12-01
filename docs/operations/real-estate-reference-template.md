# Shared real estate reference workspace

Limitless Realty is the reference implementation for the `real-estate-ai-suite`
organization template. Its private records, connected accounts, credentials,
staff destinations, subscription and credits are never template content.

## Provisioning

New self-service real estate workspaces now receive this template inside the
existing atomic `provision_client_workspace` transaction. The trial entry point
uses the same provisioner. Admin organization creation already requires an active
organization template and uses the same template provisioner.

An active assignment makes retries a no-op for template resources. The existing
owner request lock, industry guard, membership provisioning, wallet preservation
and trial controls remain in force. Missing template configuration fails the
transaction instead of creating an incomplete real estate workspace.

The template provisioner serializes on the active organization row and registers
workflows under that organization's slug. The old shared template namespace could
silently omit later tenants' workflows due to its unique constraint. Existing
tenant workflow keys are also checked before insertion, including legacy rows.

Each new workspace receives four draft agent records, seven draft workflow
records, eight empty knowledge collections and four disconnected integration
records. These records are setup configuration; they do not deploy external
workflows, connect customer channels, start campaigns or prove delivery readiness.

## Shared feature routes

| Feature | Customer portal |
| --- | --- |
| Real estate overview and readiness | `/portal/real-estate` |
| Lead CRM and contact imports | `/portal/customers` |
| Conversations | `/portal/conversations` |
| Property creation, editing and deletion | `/portal/real-estate/property-editor` |
| Property images and videos | `/portal/real-estate/media` |
| Estate classification | `/portal/real-estate/properties` |
| Estate terms, FAQs, website sources and approved knowledge | `/portal/real-estate/estates` |
| Inspection approval, rescheduling and outcomes | `/portal/real-estate/inspections` |
| Handover, reminders and delivery records | `/portal/real-estate/operations` |
| Follow-up controls and draft review | `/portal/real-estate/followups` |
| Campaigns and approved provider templates | `/portal/campaigns` |
| Payments and installment management | `/portal/real-estate/payments` |
| Maia runtime overview | `/portal/real-estate/maia` |
| Leo activity and approval records | `/portal/real-estate/leo` |
| Daily briefs | `/portal/real-estate/daily-briefs` |
| Connections, analytics, team and subscription controls | Existing portal routes |

Admin and portal estate, inspection, operations, finance, follow-up, Maia and
daily brief views use shared components. Portal access always resolves the signed
tenant membership and active real estate identity; it cannot fall back to a
platform admin's selected workspace. Catalog, knowledge, appointment, financial
and follow-up mutations retain separate permission checks. Admin preview is
read-only. Provider credentials and messaging approval boundaries remain separate.

New businesses enter their own installment handover contact. Portal forms do not
inherit Limitless Realty's staff phone, and reminder opt-in defaults to off. A
requested reminder activation still requires the existing plan entitlement.
Reference-specific social brand identities, live accounts and privileged platform
administration remain organization-owned rather than being copied into tenants.

## Production database release

Migration `20261130160826_real_estate_reference_template.sql` was applied through
the Supabase migration API after PGlite tests and a rolled-back production-schema
test. The registered remote version and local ledger were reconciled.

Installed function source MD5 values:

- `provision_client_workspace`: `5047e57813dee8677bc88ebc0ec354a9`
- `provision_organization_template`: `14a5d36fb19c50a05074e8ad5c10d646`

Both remain service-role-only. The base organization provisioner and free trial
function are unchanged. The installed functions were exercised again with two
synthetic workspaces and a retry, then rolled back. Sixteen original active
organization, wallet, subscription and integration records matched their original
hashes. No synthetic users or organizations were retained and no messages were sent.

The migration changes shared catalog configuration and function definitions only;
it does not backfill or overwrite existing tenant resources, prices or credits.

## Verification

`tests/real-estate-reference-template.test.cjs` loads the actual migration and tests
two isolated tenants, missing-template rollback, idempotency, configured wallet
preservation, draft/disconnected resource state, service-only ACLs, portal
authorization, role separation, preview mutation denial and foreign-estate rejection.

`playwright.real-estate-template.config.ts` checks fourteen portal routes at seven
Chromium widths (320–1440px) and two WebKit mobile widths (390/430px), with
screenshots, overflow checks and checks against admin-only links and inherited
reference staff details. It uses synthetic sessions and provider fixtures only.
Production database execution and local mocked browser evidence are distinct.

Release CI also runs migration-ledger, provisioning, installment, Maia and existing
real estate regression coverage. Production release status and commit identity
must be verified separately in Vercel before reporting the application live.

## Dashboard visual parity

Real estate tenant homes and the Limitless Realty home now use the same
`DashboardHomeExperience`, `RevenueHero` and `DashboardFrame`. There is no separate
customer-home card layout. The shared renderer receives tenant-specific route
maps and an explicitly organization-scoped operational snapshot, including
collections, property media, pipeline, viewing and installment summaries.

The real estate portal also uses the reference mobile header, bottom navigation,
desktop navigation rail, sidebar renderer and responsive theme layers. Trial and setup controls
remain available after the dashboard content, so they do not move its cards.
Other industry shells and their onboarding behavior are preserved.

Customer financial and appointment sources retain separate permission checks.
Admin-only notification audiences are excluded. Missing connections and denied
sources remain distinct from configured or successful operation. Social setup
belongs to each business; the common card does not connect accounts or authorize
posting.

`tests/real-estate-template/home-parity.spec.ts` compares reference and tenant card
positions, sizes, corner styles and backgrounds using the same synthetic data at
all configured desktop/mobile viewports. It also checks tenant navigation links,
mobile dismissal and overflow. Different business names, records, subscriptions
and connection states are expected to show different content within that layout.
