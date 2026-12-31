const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/load-typescript.cjs');
const endpoint = path.resolve('app/api/gencouv/support-bot/webhook/route.ts');
const secret = 'a'.repeat(64);
const token = '123:synthetic';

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

function routeWith({parsed = null, response = null, fetch = async () => assert.fail('unexpected Telegram send')} = {}) {
  return load(endpoint, {
    '@/lib/atlas/conversation.mjs': {parseUpdate: () => parsed, reply: () => ({text: 'approved answer', buttons: []}), isComplexQuestion: () => false},
    '@/lib/atlas/ai-routing': {classifyAtlasQuestion: async () => null},
    '@/lib/atlas/support-bot.mjs': {supportBotResponse: () => response ?? {input: 'start', text: 'Welcome', replyMarkup: {keyboard: []}, needsAi: false}, supportMainKeyboard: {keyboard: []}}
  }, '', {Response, AbortSignal, fetch});
}

function request(secretHeader = secret) {
  return new Request('https://example.test/api/gencouv/support-bot/webhook', {
    method: 'POST',
    headers: {'x-telegram-bot-api-secret-token': secretHeader},
    body: JSON.stringify({update_id: 1})
  });
}

test('support webhook rejects unauthenticated updates before any Telegram send', async () => {
  await withEnv({GENCOUV_SUPPORT_BOT_ENABLED: 'true', GENCOUV_SUPPORT_BOT_WEBHOOK_SECRET: secret, GENCOUV_SUPPORT_BOT_TOKEN: token}, async () => {
    const route = routeWith();
    const result = await route.POST(request('wrong'));
    assert.equal(result.status, 401);
  });
});

test('support webhook ignores non-private or unsupported updates', async () => {
  await withEnv({GENCOUV_SUPPORT_BOT_ENABLED: 'true', GENCOUV_SUPPORT_BOT_WEBHOOK_SECRET: secret, GENCOUV_SUPPORT_BOT_TOKEN: token}, async () => {
    const route = routeWith({parsed: null});
    const result = await route.POST(request());
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), {ignored: true});
  });
});

test('support webhook sends the approved reply only to the parsed private chat', async () => {
  await withEnv({GENCOUV_SUPPORT_BOT_ENABLED: 'true', GENCOUV_SUPPORT_BOT_WEBHOOK_SECRET: secret, GENCOUV_SUPPORT_BOT_TOKEN: token}, async () => {
    const calls = [];
    const route = routeWith({
      parsed: {updateId: 1, chatId: 42, input: 'start', callbackId: null},
      response: {input: 'start', text: 'Welcome', replyMarkup: {keyboard: [[{text: 'Start onboarding'}]]}, needsAi: false},
      fetch: async (url, options) => {
        calls.push({url: String(url), body: JSON.parse(options.body)});
        return new Response(JSON.stringify({ok: true}), {status: 200, headers: {'Content-Type': 'application/json'}});
      }
    });
    const result = await route.POST(request());
    assert.equal(result.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.chat_id, 42);
    assert.equal(calls[0].body.text, 'Welcome');
    assert.deepEqual(calls[0].body.reply_markup, {keyboard: [[{text: 'Start onboarding'}]]});
  });
});
