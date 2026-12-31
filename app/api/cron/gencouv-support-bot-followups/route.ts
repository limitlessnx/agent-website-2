import { timingSafeEqual } from "node:crypto";
import { supabaseRest } from "@/lib/supabase-server-rest";
import { supportBotFollowupText, onboardingResumeMarkup } from "@/lib/atlas/support-bot.mjs";

export const runtime = "nodejs";
export const maxDuration = 60;

type FollowupRow = { id: number; chat_id: number; kind: "24h" | "72h"; attempts: number; lease_at: string };
type Authorization = { authorized: boolean; chat_id: number | null; current_step: number | null; kind: "24h" | "72h" | null };

function authorized(request: Request, expected: string) {
  const left = Buffer.from("Bearer " + expected);
  const right = Buffer.from(request.headers.get("authorization") || "");
  return left.length === right.length && timingSafeEqual(left, right);
}

async function deliverSupportBotFollowup(token: string) {
  const rows = await supabaseRest<FollowupRow[]>("rpc/gencouv_support_bot_claim_followup", {method: "POST", body: "{}"});
  const row = rows[0];
  if (!row) return false;

  const authorization = (await supabaseRest<Authorization[]>("rpc/gencouv_support_bot_authorize_followup", {
    method: "POST",
    body: JSON.stringify({p_id: row.id}),
  }))[0];
  if (!authorization?.authorized || !authorization.chat_id || !authorization.current_step || !authorization.kind) return true;

  let state: "sent" | "pending" | "failed" | "uncertain" = "uncertain";
  let delay = 0;
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        chat_id: authorization.chat_id,
        text: supportBotFollowupText(authorization.current_step, authorization.kind),
        reply_markup: onboardingResumeMarkup(authorization.current_step),
        link_preview_options: {is_disabled: true},
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const result = await response.json() as {ok?: boolean; error_code?: number; parameters?: {retry_after?: number}};
    if (response.ok && result.ok === true) {
      state = "sent";
    } else if (result.error_code === 429 && row.attempts < 5) {
      state = "pending";
      delay = Math.max(60, result.parameters?.retry_after ?? 60);
    } else if (result.ok === false && result.error_code && result.error_code < 500) {
      state = "failed";
      if (result.error_code === 403) {
        await supabaseRest("gencouv_support_bot_onboarding?chat_id=eq." + authorization.chat_id, {
          method: "PATCH",
          body: JSON.stringify({telegram_blocked_at: new Date().toISOString(), updated_at: new Date().toISOString()}),
        });
      }
    }
  } catch {
    // The provider may have accepted the request; do not risk duplicate reminders.
  }

  await supabaseRest(`gencouv_support_bot_followups?id=eq.${row.id}&state=eq.sending`, {
    method: "PATCH",
    body: JSON.stringify({
      state,
      next_attempt_at: new Date(Date.now() + delay * 1000).toISOString(),
      sent_at: state === "sent" ? new Date().toISOString() : null,
      lease_at: null,
    }),
  });
  return true;
}

export async function GET(request: Request) {
  const secret = process.env.GENCOUV_ATLAS_WORKER_SECRET ?? "";
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(secret) || !authorized(request, secret)) {
    return Response.json({error: "Unauthorized"}, {status: 401});
  }

  const token = process.env.GENCOUV_SUPPORT_BOT_TOKEN ?? "";
  if (process.env.GENCOUV_SUPPORT_BOT_ENABLED !== "true" || !/^\d+:[A-Za-z0-9_-]+$/.test(token)) {
    return Response.json({enabled: false, processed: 0});
  }

  try {
    await supabaseRest(`gencouv_support_bot_followups?state=eq.sending&lease_at=lt.${encodeURIComponent(new Date(Date.now() - 120_000).toISOString())}`, {
      method: "PATCH",
      body: JSON.stringify({state: "uncertain", lease_at: null}),
    });
    await supabaseRest("rpc/gencouv_support_bot_reconcile_followups", {method: "POST", body: "{}"});
    await supabaseRest("rpc/gencouv_support_bot_schedule_followups", {method: "POST", body: "{}"});
    const processed = await deliverSupportBotFollowup(token);
    return Response.json({enabled: true, processed: processed ? 1 : 0});
  } catch {
    return Response.json({error: "Support-bot follow-up worker failed"}, {status: 503});
  }
}
