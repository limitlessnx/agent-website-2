# Flux Studio production YouTube readiness

Only connect the production workspace at https://fluxknight.space/dashboard/flux-studio. Register exactly https://fluxknight.space/api/flux-studio/youtube/callback on the correct Google web client. Enable YouTube Data API v3 and ensure the grant supports a durable offline refresh token. Request channel read and video upload in one consent. Do not ask the owner to connect a preview or upload a public test.

Keep FLUX_STUDIO_YOUTUBE_PUBLISHER_READY off until the tenant-scoped publisher, safe credential reads, exact channel validation, approved asset ingestion, idempotent resumable uploads, explicit visibility and verified release safeguards are implemented. The callback saves the credential in Vault and does not activate public publication. Before approving an upload, verify the media object, title, audience setting, schedule and target channel. This change does not implement or activate a production uploader.
