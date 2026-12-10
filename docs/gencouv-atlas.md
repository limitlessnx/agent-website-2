# Atlas — acquisition milestone
Isolated Gencouv module, disabled by default. No existing tenant or provider settings are changed.
## Configuration
Create a Telegram bot with BotFather. Store token in GENCOUV_ATLAS_BOT_TOKEN, generate a random Telegram-compatible GENCOUV_ATLAS_WEBHOOK_SECRET, apply the dedicated migration, then enable GENCOUV_ATLAS_ENABLED=true. Register the HTTPS /api/gencouv/atlas/webhook endpoint using Telegram setWebhook with secret_token and allowed_updates ["message","callback_query"]. Do not commit credentials. Verify private chat start and opt-in/unsubscribe. Investor credentials must remain in private secret storage, never in code.
Campaign attribution: t.me/<bot>?start=tiktok_a or tiktok_b.
## Milestone 1
Deterministic welcome, strategy profiles, registration/funding guidance, group link, explicit consent and subscriber capture, first-touch attribution, duplicate update protection. Subscriber table is service-role only. Delivery is currently best effort; before production activation implement durable outbound retry and receipt handling, including out-of-order updates.
## Remaining implementation
- Confirm current broker settings and accurate onboarding screenshots; clarify exact $2,000 boundary.
- Persist confirmed onboarding stages and community membership (bot admin access needed). Notify admin on qualified leads and human handover, with consent and minimal data.
- Build scheduled follow-ups after 24h, day 3, day 7 and Friday, stopping on opt-out or conversion as applicable.
- Detect only administrator-approved performance source posts; rewrite without changing figures or omitting losses, drawdowns, or risk. Send draft to numeric allowlisted admin chat for approval/edit/schedule/cancel, idempotent broadcast delivery with rate limits, retry and audit.
- Dashboard CRM and metrics; distinguish API acceptance from actual read/delivery and confirmed joins from link clicks.
- AI fallback using approved knowledge, no financial guarantees, no pressure, no collection of credentials or funds, route sensitive queries to @limitlessn.
- Secondary services: bot $2,000; mentorship $500. Primary: Nexus and Ironclad copy trading.
- Personality weights: education 30%, conversion 30%, community 30%, support 10%.
- Before enabling live: migration and webhook test, secure admin setup, verify regulatory and broker eligibility, end-to-end delivery and security tests.
