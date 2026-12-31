import {timingSafeEqual} from 'node:crypto';

export const runtime = 'nodejs';
export const maxDuration = 25;
const webhook = 'https://fluxknight.space/api/gencouv/support-bot/webhook';
const expectedBot = 'limtless_forex_bot';
const updates = ['message'];

function reply(status: number, state: string) {
  return Response.json({state}, {status, headers: {'Cache-Control': 'no-store'}});
}

export async function POST(request: Request) {
  const env = process.env;
  const key = env.GENCOUV_SUPPORT_BOT_SETUP_KEY ?? '';
  const secret = env.GENCOUV_SUPPORT_BOT_WEBHOOK_SECRET ?? '';
  const token = env.GENCOUV_SUPPORT_BOT_TOKEN ?? '';
  if (env.VERCEL_ENV !== 'production' || env.GENCOUV_SUPPORT_BOT_ENABLED !== 'true' ||
      !/^[a-f0-9]{64}$/.test(key) || !/^[A-Za-z0-9_-]{32,256}$/.test(secret) || !/^\d+:[A-Za-z0-9_-]+$/.test(token)) {
    return reply(404, 'setup_disabled');
  }

  const authorization = request.headers.get('authorization') ?? '';
  const proposed = Buffer.from(authorization);
  const known = Buffer.from(`Bearer ${key}`);
  if (proposed.length !== known.length || !timingSafeEqual(proposed, known)) return reply(401, 'unauthorized');

  const action = new URL(request.url).searchParams.get('action');
  if (action !== 'status' && action !== 'connect') return reply(400, 'invalid_action');

  async function telegram(method: 'getMe' | 'getWebhookInfo' | 'setWebhook', body = {}) {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', redirect: 'error', cache: 'no-store',
      headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), signal: AbortSignal.timeout(5000)
    });
    const data = await response.json();
    if (!response.ok || data?.ok !== true) throw new Error('Telegram request failed');
    return data.result;
  }

  try {
    const bot = await telegram('getMe');
    if (bot?.is_bot !== true || bot?.username?.toLowerCase() !== expectedBot) return reply(409, 'unexpected_bot');
    const before = await telegram('getWebhookInfo');
    if (typeof before?.url !== 'string') return reply(502, 'unverified_webhook');
    if (before.url === webhook) return reply(200, 'already_registered');
    if (before.url !== '') return reply(409, 'different_webhook_preserved');
    if (action === 'status') return reply(200, 'not_registered');
    if (before.pending_update_count !== 0) return reply(409, 'pending_updates_preserved');
    const registered = await telegram('setWebhook', {
      url: webhook, secret_token: secret, allowed_updates: updates, drop_pending_updates: false
    });
    const after = await telegram('getWebhookInfo');
    if (registered !== true || after?.url !== webhook || !Array.isArray(after.allowed_updates) ||
        after.allowed_updates.length !== updates.length || !updates.every(update => after.allowed_updates.includes(update))) {
      return reply(502, 'registration_unverified');
    }
    return reply(200, 'registered');
  } catch {
    return reply(502, 'telegram_check_failed');
  }
}
