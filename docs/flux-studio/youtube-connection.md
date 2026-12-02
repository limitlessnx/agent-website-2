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
