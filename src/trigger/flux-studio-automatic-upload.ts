import { schedules } from "@trigger.dev/sdk/v3";

// Vercel owns YouTube and Supabase secrets. The task knows only its service auth.
export const fluxStudioAutomaticUpload = schedules.task({
  id: "flux-studio-automatic-upload",
  // No declarative schedule: deploying an off worker must not create paid no-op runs.
  // Attach only to the verified production plan after its dry run.
  maxDuration: 300,
  retry: { maxAttempts: 1 },
  run: async () => {
    if (process.env.FLUX_STUDIO_AUTOMATIC_WORKER_ENABLED !== "true") return { state: "disabled" };
    const secret = process.env.FLUX_STUDIO_AUTOMATIC_WORKER_SECRET?.trim();
    if (!secret || secret.length < 32) throw new Error("Flux Studio worker secret is unavailable");
    const response = await fetch("https://fluxknight.space/api/cron/flux-studio-automatic-upload", {
      method: "POST", headers: { Authorization: `Bearer ${secret}` },
      redirect: "error", signal: AbortSignal.timeout(275_000),
    });
    if (!response.ok) throw new Error(`Flux Studio automatic worker HTTP ${response.status}`);
    const result = await response.json();
    if (result?.state === "held") throw new Error("Flux Studio job held; inspect queue");
    return result;
  },
});
