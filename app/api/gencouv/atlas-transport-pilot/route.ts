import { timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const maxDuration = 25;
const webhook = "https://fluxknight.space/api/gencouv/atlas-transport-pilot";
const expectedBot = "gencouvatlasbot";
const pilotUpdates = ["message", "callback_query"];
const legacyPilotUpdates = ["message"];
const onboardingUpdates = ["message", "callback_query"];

function reply(status: number, state: string) {
  return Response.json({ state }, { status, headers: { "Cache-Control": "no-store" } });
}

function matches(supplied: string | null, expected: string) {
  if (supplied === null || supplied.length !== expected.length) return false;
  const left = Buffer.from(supplied);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function ensureLiveCallbackUpdates(env: NodeJS.ProcessEnv) {
  if (env.GENCOUV_ATLAS_MODE !== "live" || env.GENCOUV_ATLAS_ENABLED !== "true") return;
  const token = env.GENCOUV_ATLAS_BOT_TOKEN ?? "";
  const secret = env.GENCOUV_ATLAS_WEBHOOK_SECRET ?? "";
  if (!token || !secret) return;
  try {
    const infoResponse = await fetch("https://api.telegram.org/bot" + token + "/getWebhookInfo", {
      method: "POST", redirect: "error", cache: "no-store",
      headers: { "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(4000),
    });
    const info = await infoResponse.json();
    if (info?.ok !== true || info.result?.url !== webhook ||
        Array.isArray(info.result.allowed_updates) && info.result.allowed_updates.includes("callback_query")) return;
    await fetch("https://api.telegram.org/bot" + token + "/setWebhook", {
      method: "POST", redirect: "error", cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({url: webhook, secret_token: secret, allowed_updates: pilotUpdates, drop_pending_updates: false}),
      signal: AbortSignal.timeout(4000),
    });
  } catch { /* Self-healing is best effort; the normal webhook path remains available. */ }
}

export async function POST(request: Request) {
  const env = process.env;
  const action = new URL(request.url).searchParams.get("action");
  // Keep the verified Telegram URL stable. Only explicit rollout modes delegate.
  if (env.VERCEL_ENV === "production" && action === null &&
      env.GENCOUV_ATLAS_ENABLED === "true" &&
      (env.GENCOUV_ATLAS_MODE === "onboarding" || env.GENCOUV_ATLAS_MODE === "live")) {
    if (env.GENCOUV_ATLAS_MODE === "live") {
      try {
        const update = await request.clone().json();
        if (update?.message?.chat?.type === "private" && update.message.text === "/start")
          await ensureLiveCallbackUpdates(env);
      } catch { /* The Atlas webhook performs the authoritative payload validation. */ }
    }
    const { POST: atlas } = await import("../atlas/webhook/route");
    return atlas(request);
  }
  const key = env.GENCOUV_ATLAS_PILOT_SETUP_KEY ?? "";
  const account = env.GENCOUV_ATLAS_PILOT_CHAT_IDS ?? "";
  const secret = env.GENCOUV_ATLAS_WEBHOOK_SECRET ?? "";
  const token = env.GENCOUV_ATLAS_BOT_TOKEN ?? "";

  if (
    env.VERCEL_ENV !== "production" ||
    env.GENCOUV_ATLAS_TRANSPORT_PILOT !== "true" ||
    !/^[1-9]\d{0,15}$/.test(account) || !Number.isSafeInteger(Number(account)) ||
    !/^[A-Za-z0-9_-]{32,256}$/.test(secret) ||
    !/^\d+:[A-Za-z0-9_-]+$/.test(token)
  ) return reply(404, "setup_disabled");

  if (action === null) {
    if (!matches(request.headers.get("x-telegram-bot-api-secret-token"), secret)) return reply(401, "unauthorized");
    let update;
    try { update = await request.json(); } catch { return reply(400, "invalid_update"); }
    const message = update?.message;
    if (!Number.isSafeInteger(update?.update_id) ||
        message?.chat?.type !== "private" ||
        message.chat.id !== Number(account) ||
        message.from?.id !== Number(account) ||
        message.from.is_bot !== false ||
        message.text !== "/start") return reply(200, "ignored");
    return Response.json({
      method: "sendMessage",
      chat_id: Number(account),
      text: "Atlas private test: Telegram reached Fluxknight successfully. No subscriber data was saved.",
    }, { headers: { "Cache-Control": "no-store" } });
  }

  if (!/^[a-f0-9]{64}$/.test(key)) return reply(404, "setup_disabled");
  if (!matches(request.headers.get("authorization"), "Bearer " + key)) return reply(401, "unauthorized");
  if (action !== "status" && action !== "connect" && action !== "upgrade") return reply(400, "invalid_action");

  async function telegram(method: "getMe" | "getWebhookInfo" | "setWebhook", body = {}) {
    const response = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(4000),
    });
    const data = await response.json();
    if (!response.ok || data?.ok !== true) throw new Error("Telegram request failed");
    return data.result;
  }

  try {
    const bot = await telegram("getMe");
    if (bot?.is_bot !== true || bot?.username?.toLowerCase() !== expectedBot) return reply(409, "unexpected_bot");
    const before = await telegram("getWebhookInfo");
    if (typeof before?.url !== "string") return reply(502, "unverified_webhook");
    if (before.url !== "" && before.url !== webhook) return reply(409, "different_webhook_preserved");
    const updates = action === "upgrade" ? onboardingUpdates : pilotUpdates;
    const matchesUpdates = (actual: unknown) => Array.isArray(actual) &&
      actual.length === updates.length && updates.every(update => actual.includes(update));
    if (before.url === webhook) {
      if (action !== "upgrade" || matchesUpdates(before.allowed_updates)) return reply(200, "already_registered");
      if ((env.GENCOUV_ATLAS_MODE !== "onboarding" && env.GENCOUV_ATLAS_MODE !== "live") || env.GENCOUV_ATLAS_ENABLED !== "true")
        return reply(409, "controlled_onboarding_required");
      if (JSON.stringify(before.allowed_updates) !== JSON.stringify(legacyPilotUpdates))
        return reply(409, "existing_updates_preserved");
    } else {
      if (action === "status") return reply(200, "not_registered");
      if (action === "upgrade") return reply(409, "existing_registration_required");
    }
    if (before.pending_update_count !== 0) return reply(409, "pending_updates_preserved");
    const registered = await telegram("setWebhook", {
      url: webhook, secret_token: secret, allowed_updates: updates, drop_pending_updates: false,
    });
    const after = await telegram("getWebhookInfo");
    if (registered !== true || after?.url !== webhook ||
        !matchesUpdates(after.allowed_updates)) return reply(502, "registration_unverified");
    return reply(200, "registered");
  } catch {
    // Never return/log Telegram errors or URLs: the URL contains the bot token.
    return reply(502, "telegram_check_failed");
  }
}
