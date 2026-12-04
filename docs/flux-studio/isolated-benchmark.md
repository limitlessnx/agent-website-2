# Isolated Flux Studio benchmark

The benchmark-only configuration `trigger.flux-studio-isolated.config.ts` targets project `proj_yovhjpcqrsdmltpuuysd`. It does not use the shared Fluxknight Trigger.dev configuration or its tasks. The existing SDK and build packages are pinned to 4.8.1.

After authorizing the Trigger.dev CLI with the account that owns this project, start the local development worker with `npx trigger.dev@4.8.1 dev start --config trigger.flux-studio-isolated.config.ts --max-concurrent-runs 1`. The worker registers `flux-studio-cpu-benchmark`; it does not schedule work or publish. Run it using the CLI or dashboard in this project's development environment. The task is a synthetic 10-second codec benchmark, not a soundtrack or video-production validation.

The separate Trigger.dev project is connected to this repository and tracks `feat/flux-studio-isolated-benchmark`, using this isolated config file. Its production environment is isolated from the existing Fluxknight project. Do not copy the shared production key, commit credentials, or deploy this benchmark-only image to the shared Fluxknight project. A successful build or task registration does not verify Drive, music generation, publishing, or tenant integration.
