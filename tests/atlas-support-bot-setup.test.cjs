const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/load-typescript.cjs');
const endpoint = path.resolve('app/api/gencouv/support-bot/setup/route.ts');
const setupKey = 'b'.repeat(64);
const secret = 'c'.repeat(64);
const token = '123:synthetic';
const webhook = 'https://fluxknight.space/api/gencouv/support-bot/webhook';

function withEnv(values, run) {
  const previous = {};
  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key];
    process.env[key] = value;
  }
  return Promise.resolve().then(run).finally(() => {
    for (const key of Object.keys(values)) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
}

const env = {
  VERCEL_ENV: 'production',
  GENCOUV_SUPPORT_BOT_ENABLED: 'true',
  GENCOUV_SUPPORT_BOT_SETUP_KEY: setupKey,
  GENCOUV_SUPPORT_BOT_WEBHOOK_SECRET: secret,
  GENCOUV_SUPPORT_BOT_TOKEN: token
};
function request(action = 'connect', authorization = `Bearer ${setupKey}`) {
  return new Request(`https://fluxknight.space/api/gencouv/support-bot/setup?action=${action}`, {method: 'POST', headers: {authorization}});
}
function apiResponse(result) {
  return new Response(JSON.stringify({ok: true, result}), {status: 200, headers: {'Content-Type': 'application/json'}});
}
const runtime = {Response, URL, AbortSignal};

test('support-bot setup requires its private authorization key', async () => {
  await withEnv(env, async () => {
    let calls = 0;
    const route = load(endpoint, {}, '', {...runtime, fetch: async () => {calls++; return apiResponse({});}});
    const result = await route.POST(request('connect', 'Bearer wrong'));
    assert.equal(result.status, 401);
    assert.equal(calls, 0);
  });
});

test('support-bot setup preserves a different existing Telegram webhook', async () => {
  await withEnv(env, async () => {
    const methods = [];
    const route = load(endpoint, {}, '', {...runtime, fetch: async url => {
      const method = String(url).split('/').pop();
      methods.push(method);
      return method === 'getMe' ? apiResponse({is_bot: true, username: 'Limtless_Forex_Bot'}) : apiResponse({url: 'https://other.example/webhook', pending_update_count: 0});
    }});
    const result = await route.POST(request());
    assert.equal(result.status, 409);
    assert.deepEqual(methods, ['getMe', 'getWebhookInfo']);
    assert.deepEqual(await result.json(), {state: 'different_webhook_preserved'});
  });
});

test('support-bot setup verifies identity and registration without dropping pending updates', async () => {
  await withEnv(env, async () => {
    const calls = [];
    let webhookInfoCount = 0;
    const route = load(endpoint, {}, '', {...runtime, fetch: async (url, options) => {
      const method = String(url).split('/').pop();
      calls.push({method, body: options.body ? JSON.parse(options.body) : null});
      if (method === 'getMe') return apiResponse({is_bot: true, username: 'Limtless_Forex_Bot'});
      if (method === 'getWebhookInfo') {
        webhookInfoCount++;
        return apiResponse(webhookInfoCount === 1
          ? {url: '', pending_update_count: 0}
          : {url: webhook, pending_update_count: 0, allowed_updates: ['message']});
      }
      return apiResponse(true);
    }});
    const result = await route.POST(request());
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), {state: 'registered'});
    assert.deepEqual(calls.map(call => call.method), ['getMe', 'getWebhookInfo', 'setWebhook', 'getWebhookInfo']);
    assert.equal(calls[2].body.url, webhook);
    assert.equal(calls[2].body.secret_token, secret);
    assert.equal(calls[2].body.drop_pending_updates, false);
    assert.deepEqual(calls[2].body.allowed_updates, ['message']);
  });
});
