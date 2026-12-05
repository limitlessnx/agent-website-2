# Flux Studio daily release dispatcher

The production-only Trigger task checks the existing calendar at 06:00 Lagos
time on Tuesday, Thursday, Saturday and Sunday. Planned publishing is at 10:00
Lagos time, but the exact approved stored time is authoritative. The task does
not create slots or invent publication times; already scheduled manual uploads
are not moved.
The daily start date is explicit, so already-manual releases are skipped.
The uploader must have an exact matching private video and QA evidence
registered at the same archive attempt, verified technical and rights flags,
a future scheduled time, explicit week approval, and a private queue object
with the pinned ranges and ETags. Approved records without a trusted ingest
receipt are not eligible.

Deploy inert first. Complete the PostgreSQL fixture and check a real private
object's authenticated ranges and ETags. Configure only the production worker
flags and matching dedicated secret, with public uploads and daily dispatch
still off. Run the manual `flux-studio-publishing-preflight` task; require
`preflight_ok` to confirm service authentication, channel authorization and
read-only queue access. Preflight never claims a job or contacts YouTube.
Only then enable release with the full configuration:
- Trigger production only: FLUX_STUDIO_DAILY_RELEASE_ENABLED=true and existing
  automatic-worker enable flag and dedicated route secret.
- Vercel production only: the matching automatic-worker secret, worker/public
  enable flags and FLUX_STUDIO_DAILY_RELEASE_START (ISO Lagos date).
- Do not set the cutoff to an already manually uploaded date. No retries
  should send bytes within two minutes of the release. Reconcile existing
  YouTube sessions if a scheduled upload is held; do not replace them.
- Rollback: disable the daily Trigger task and Vercel public flag. A rollback
  does not unschedule any already accepted YouTube release.
