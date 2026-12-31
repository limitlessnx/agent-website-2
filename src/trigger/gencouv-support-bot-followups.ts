import { schedules } from "@trigger.dev/sdk";

export const gencouvSupportBotFollowups = schedules.task({
  id: "gencouv-support-bot-followups",
  cron: { pattern: "*/5 * * * *", environments: ["PRODUCTION"] },
  maxDuration: 75,
  run: async () => {
    const secret = process.env.GENCOUV_ATLAS_WORKER_SECRET;
    if (!secret) return { configured: false };

    const response = await fetch("https://fluxknight.space/api/cron/gencouv-support-bot-followups", {
      headers: { Authorization: "Bearer " + secret },
      redirect: "error",
      signal: AbortSignal.timeout(65000),
    });
    if (!response.ok) throw new Error("Support-bot follow-up worker failed: " + response.status);
    return { configured: true };
  },
});
