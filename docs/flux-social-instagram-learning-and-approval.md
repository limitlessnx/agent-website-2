# Fluxknight Instagram learning and safe publishing

- Weekly generation uses the existing Monday Insights refresh and does not add a new recurring worker.
- When data is thin, vary one of hook, visual, caption, or hashtags. A trend is a potential input, not a claim of popularity on Instagram. The supported public feeds are bounded and optional. Model context never includes a copied competitor caption or media.
- When data is credible, compare same-platform and same-format posts, checking age and sample size. The experiment table additionally matches topic and age, and requires three untagged baseline posts. These are directional comparisons, not causal estimates.
- Automatic approval is disabled until Fluxknight is explicitly activated following a production dry run. The existing 6 p.m. Lagos Instagram schedule and existing readiness checks remain. No additional publisher or provider auth is introduced.
- Trigger task `flux-social-daily-publishing-cycle` supports `{ "approvalDryRun": true }`, which reads candidate posts and verifies their media access but performs no writes, scheduling or dispatch. Protected states and existing schedules are excluded.
- The owner can pause the automatic approval pilot in Review. A paused automatic decision cannot dispatch or publish; prior human-approved schedules and Limitless Realty are unchanged. Never activate for multiple tenants or platforms.
