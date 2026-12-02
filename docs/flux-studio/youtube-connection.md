# Flux Studio: internal Fluxknight home module (supersedes tenant pilot)

The first channel is Limitlessmind Music (@Limitlessmindhaven). Access at /dashboard/flux-studio in the Fluxknight system context. No tenant registration or separate auth account. A live Supabase account with verified email and active platform_super_admins membership is required at each read and OAuth step; legacy cookie-only and tenant-owner sessions cannot authorize. Resolve the active organizations.slug=fluxknight row, never a caller-provided organization. Keep FLUX_STUDIO_YOUTUBE_ORG_ID bound to that verified home UUID. The existing callback path stays unchanged.

Read-only connection only; existing state HMAC, PKCE, handle matching and Vault RPC remain. Old tenant page redirects to /portal and tenant actions reject. Existing tenant-owner control-plane and worker SQL proposals are NOT authorized for the home module; keep worker disabled and do not deploy those RPCs until explicit live platform-admin checks are designed and tested. No Leo mutation, uploads, publishing, multiple channel records or token refresh consumer yet. No schema or production rollout authorized by this commit. First validate isolated staging with synthetic admin and tenant fixtures, then install additive schema and enable the home workspace only after reviewed migration, Vault tests, build and security tests. Preview postbuild has unrelated production-capable actions; do not deploy with live external-service credentials until gated.

## Original OAuth configuration reference (tenant language superseded above)

# Flux Studio YouTube connection (read-only pilot)

This draft adds an owner-only Google OAuth connection for one explicitly configured Flux Studio organization. It requests only `youtube.readonly`, uses state and PKCE, verifies that YouTube's `forHandle` result has the same channel ID as the channel selected during authorization, and stores the refresh credential through the existing server-only Vault RPC. It cannot upload, schedule, or publish. A successful OAuth response is not a publishing authorization.

The intended handle is `@Limitlessmindhaven`. Configure the following **server-only** settings only in a verified staging deployment, never in browser code or source control:

- `FLUX_STUDIO_YOUTUBE_ENABLED=true`
- `FLUX_STUDIO_YOUTUBE_CLIENT_ID` and `FLUX_STUDIO_YOUTUBE_CLIENT_SECRET`: a Google web OAuth client authorized for YouTube Data API access.
- `FLUX_STUDIO_YOUTUBE_REDIRECT_URI`: the exact registered HTTPS callback, ending in `/api/flux-studio/youtube/callback`.
- `FLUX_STUDIO_YOUTUBE_STATE_SECRET`: an independently generated, secret value of at least 32 bytes.
- `FLUX_STUDIO_YOUTUBE_ORG_ID`: the **verified** organization UUID, not a guessed name match.
- `FLUX_STUDIO_YOUTUBE_HANDLE=@Limitlessmindhaven`.

The existing Flux Studio schema and workspace must first be safely installed, enabled, and checked for the intended active organization; the owner must sign in to Fluxknight and personally grant Google consent, choosing the target YouTube channel. Google must have the callback registered and the Data API enabled. Depending on the OAuth consent screen's state and Google's verification requirements, the owner's Google account may need to be an authorized test user. Do not paste OAuth secrets or authorization codes into chat. No new Google project, API access, or paid infrastructure has been activated by this code.

Before deployment, run the Flux Studio access and database security tests, validate the existing Vault functions and tenant isolation against staging, check OAuth redirect configuration and Google consent, and execute a live test with a non-production tenant. The currently proposed workspace schema has not been deployed. This change does not supply a dashboard analytics integration, token refresh consumer, revocation flow, upload authorization, or publishing scheduler. It has not been live-authorized or deployed.
