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

const enabledEnv = {GENCOUV_SUPPORT_BOT_ENABLED: 'true', GENCOUV_SUPPORT_BOT_WEBHOOK_SECRET: secret, GENCOUV_SUPPORT_BOT_TOKEN: token};
const state = (current_step, version = current_step) => ({chat_id:42,current_step,status:'active',activity_version:version,reminders_opted_out:false,accepted:true});

function routeWith({parsed = null, response = null, fetch = async () => assert.fail('unexpected Telegram send'), supabaseRest = async () => []} = {}) {
  return load(endpoint, {
    '@/lib/atlas/conversation.mjs': {parseUpdate: () => parsed},
    '@/lib/atlas/support-bot.mjs': {
      normalizeSupportInput: value => {
        const input = String(value || '').trim().toLowerCase();
        if (input === 'start onboarding') return 'onboarding';
        if (['next step', 'continue', 'continue onboarding'].includes(input)) return 'next';
        if (['show current step', 'return to my step'].includes(input)) return 'current';
        return input;
      },
      supportBotResponse: () => response ?? {input:'question',text:'Lirunex FAQ answer',replyMarkup:{keyboard:[]},needsAi:false},
      supportMainKeyboard: {keyboard: []},
      onboardingStepResponse: step => ({input:'onboarding_step',step,text:`STEP ${step} OF 7`,replyMarkup:{inline_keyboard:[[{text:'Next step',callback_data:`support:onboarding:next:${step}`}]]},needsAi:false}),
      onboardingResumeMarkup: step => ({inline_keyboard:[[{text:`Show Step ${step}`,callback_data:`support:onboarding:current:${step}`}]]})
    },
    '@/lib/supabase-server-rest': {supabaseRest}
  }, '', {Response, AbortSignal, fetch});
}

function request(secretHeader = secret) {
  return new Request('https://example.test/api/gencouv/support-bot/webhook', {
    method: 'POST',
    headers: {'x-telegram-bot-api-secret-token': secretHeader},
    body: JSON.stringify({update_id: 1})
  });
}

function telegramFetch(calls) {
  return async (url, options) => {
    calls.push({url: String(url), body: options?.body ? JSON.parse(options.body) : null});
    return new Response(JSON.stringify({ok: true}), {status: 200, headers: {'Content-Type': 'application/json'}});
  };
}

test('support webhook rejects unauthenticated updates before any Telegram send', async () => {
  await withEnv(enabledEnv, async () => {
    const route = routeWith();
    const result = await route.POST(request('wrong'));
    assert.equal(result.status, 401);
  });
});

test('support webhook ignores non-private or unsupported updates', async () => {
  await withEnv(enabledEnv, async () => {
    const route = routeWith({parsed: null});
    const result = await route.POST(request());
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), {ignored: true});
  });
});

test('start onboarding writes its own state and sends only Step 1', async () => {
  await withEnv(enabledEnv, async () => {
    const calls = [];
    const dbCalls = [];
    const route = routeWith({
      parsed: {updateId: 1, chatId: 42, input: 'start onboarding', callbackId: null},
      supabaseRest: async (path, options) => {
        dbCalls.push({path, body: options?.body && JSON.parse(options.body)});
        return [{...state(1), accepted:true}];
      },
      fetch: telegramFetch(calls)
    });
    const result = await route.POST(request());
    assert.equal(result.status, 200);
    assert.match(dbCalls[0].path,/rpc\/gencouv_support_bot_apply_update/);
    assert.equal(dbCalls[0].body.p_action,'start');
    assert.equal(calls.length,1);
    assert.equal(calls[0].body.chat_id,42);
    assert.match(calls[0].body.text,/STEP 1 OF 7/);
    assert.doesNotMatch(calls[0].body.text,/STEP 2 OF 7/);
    assert.equal(calls[0].body.reply_markup.inline_keyboard[0][0].callback_data,'support:onboarding:next:1');
  });
});

test('an exact Next step callback advances one step and acknowledges the callback', async () => {
  await withEnv(enabledEnv, async () => {
    const calls = [];
    const dbCalls = [];
    const route = routeWith({
      parsed: {updateId: 2, chatId: 42, input: 'support:onboarding:next:1', callbackId: 'cb-1'},
      supabaseRest: async (path, options) => {
        dbCalls.push({path, body: options?.body && JSON.parse(options.body)});
        return [{...state(2), accepted:true}];
      },
      fetch: telegramFetch(calls)
    });
    const result = await route.POST(request());
    assert.equal(result.status,200);
    assert.equal(dbCalls[0].body.p_action,'next');
    assert.equal(dbCalls[0].body.p_expected_step,1);
    assert.equal(calls.length,2);
    assert.match(calls[0].url,/answerCallbackQuery/);
    assert.match(calls[1].url,/sendMessage/);
    assert.match(calls[1].body.text,/STEP 2 OF 7/);
  });
});

test('typed Next text keeps the user on the current step and asks for a button tap', async () => {
  await withEnv(enabledEnv, async () => {
    const calls = [];
    const dbCalls = [];
    const route = routeWith({
      parsed: {updateId: 22, chatId: 42, input: 'Next step', callbackId: null},
      supabaseRest: async (path, options) => {
        dbCalls.push({path, body: options?.body && JSON.parse(options.body)});
        return [{...state(3, 4), accepted: true}];
      },
      fetch: telegramFetch(calls)
    });
    const result = await route.POST(request());
    assert.equal(result.status, 200);
    assert.equal(dbCalls.length, 1);
    assert.equal(dbCalls[0].body.p_action, 'activity');
    assert.equal(calls.length, 1);
    assert.match(calls[0].body.text, /tap “Next step” below/i);
    assert.match(calls[0].body.text, /STEP 3 OF 7/);
    assert.doesNotMatch(calls[0].body.text, /STEP 4 OF 7/);
    assert.equal(calls[0].body.reply_markup.inline_keyboard[0][0].callback_data, 'support:onboarding:next:3');
  });
});

test('callback data in ordinary text without a callback ID does not advance onboarding', async () => {
  await withEnv(enabledEnv, async () => {
    const calls = [];
    const dbCalls = [];
    const route = routeWith({
      parsed: {updateId: 23, chatId: 42, input: 'support:onboarding:next:1', callbackId: null},
      supabaseRest: async (path, options) => {
        dbCalls.push({path, body: options?.body && JSON.parse(options.body)});
        return path.includes('onboarding?') ? [state(1, 1)] : [{...state(1, 2), accepted: true}];
      },
      fetch: telegramFetch(calls)
    });
    const result = await route.POST(request());
    assert.equal(result.status, 200);
    assert.equal(dbCalls.length, 2);
    assert.equal(dbCalls[1].body.p_action, 'activity');
    assert.notEqual(dbCalls[1].body.p_action, 'next');
    assert.equal(calls.length, 1);
    assert.doesNotMatch(calls[0].url, /answerCallbackQuery/);
    assert.doesNotMatch(calls[0].body.text, /STEP 2 OF 7/);
  });
});

test('a Lirunex question updates activity and returns the user to the same active step', async () => {
  await withEnv(enabledEnv, async () => {
    const calls = [];
    const dbCalls = [];
    const route = routeWith({
      parsed: {updateId: 3, chatId: 42, input: 'How do withdrawals work?', callbackId: null},
      response: {input:'faq',text:'Lirunex says the Finance area handles withdrawals; see https://lirunex.com/deposit-withdrawal/',replyMarkup:{keyboard:[]},needsAi:false},
      supabaseRest: async (path, options) => {
        dbCalls.push({path, body: options?.body && JSON.parse(options.body)});
        if (path.includes('gencouv_support_bot_onboarding?')) return [state(4,4)];
        if (path.includes('apply_update')) return [state(4,5)];
        return [];
      },
      fetch: telegramFetch(calls)
    });
    const result = await route.POST(request());
    assert.equal(result.status,200);
    assert.equal(dbCalls.length,2);
    assert.equal(dbCalls[1].body.p_action,'activity');
    assert.match(calls[0].body.text,/Lirunex says the Finance area/);
    assert.match(calls[0].body.text,/still on Step 4 of 7/);
    assert.equal(calls[0].body.reply_markup.inline_keyboard[0][0].callback_data,'support:onboarding:current:4');
  });
});

test('support webhook sends the approved welcome only to the parsed private chat', async () => {
  await withEnv(enabledEnv, async () => {
    const calls = [];
    const route = routeWith({
      parsed: {updateId: 4, chatId: 42, input: 'start', callbackId: null},
      response: {input: 'start', text: 'Welcome', replyMarkup: {keyboard: [[{text: 'Start onboarding'}]]}, needsAi: false},
      fetch: telegramFetch(calls)
    });
    const result = await route.POST(request());
    assert.equal(result.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.chat_id, 42);
    assert.equal(calls[0].body.text, 'Welcome');
    assert.deepEqual(calls[0].body.reply_markup, {keyboard: [[{text: 'Start onboarding'}]]});
  });
});
