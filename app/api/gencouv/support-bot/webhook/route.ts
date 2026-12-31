import {timingSafeEqual} from 'node:crypto';
import {parseUpdate} from '@/lib/atlas/conversation.mjs';
import {
  normalizeSupportInput,
  supportBotResponse,
  supportMainKeyboard,
  onboardingStepResponse,
  onboardingResumeMarkup
} from '@/lib/atlas/support-bot.mjs';
import {supabaseRest} from '@/lib/supabase-server-rest';

export const runtime = 'nodejs';
export const maxDuration = 30;

type OnboardingState = {
  chat_id: number;
  current_step: number;
  status: 'active' | 'completed';
  activity_version: number;
  reminders_opted_out: boolean;
  accepted?: boolean;
};

type SupportResponse = {input: string; text: string; replyMarkup?: unknown; needsAi?: boolean};

function sameSecret(expected: string, received: string) {
  const left = Buffer.from(expected);
  const right = Buffer.from(received);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function applyOnboardingUpdate(chatId: number, action: string, expectedStep: number | null = null) {
  const rows = await supabaseRest<OnboardingState[]>('rpc/gencouv_support_bot_apply_update', {
    method: 'POST',
    body: JSON.stringify({p_chat_id: chatId, p_action: action, p_expected_step: expectedStep}),
  });
  return rows[0] ?? null;
}

async function readOnboardingState(chatId: number) {
  const rows = await supabaseRest<OnboardingState[]>(
    `gencouv_support_bot_onboarding?chat_id=eq.${chatId}&select=chat_id,current_step,status,activity_version,reminders_opted_out&limit=1`
  );
  return rows[0] ?? null;
}

async function answerCallback(token: string, callbackId: string) {
  try {
    await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
      method: 'POST',
      cache: 'no-store',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({callback_query_id: callbackId}),
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    // A timed-out callback acknowledgement should not prevent the bot reply.
  }
}

async function sendSupportMessage(token: string, chatId: number, text: string, replyMarkup: unknown) {
  const sent = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    cache: 'no-store',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({chat_id: chatId, text, reply_markup: replyMarkup, link_preview_options: {is_disabled: true}}),
    signal: AbortSignal.timeout(10_000),
  });
  const result = await sent.json() as {ok?: boolean};
  return sent.ok && result.ok === true;
}

function addCurrentStepContext(response: SupportResponse, state: OnboardingState, includeStop = true): SupportResponse {
  if (state.status !== 'active') return response;
  return {
    ...response,
    text: `${response.text}\n\nYou’re still on Step ${state.current_step} of 7. Tap “Show Step ${state.current_step}” to continue from here.`,
    replyMarkup: onboardingResumeMarkup(state.current_step, includeStop),
  };
}

function completionResponse(): SupportResponse {
  return {
    input: 'onboarding_complete',
    text: '✅ Thanks for confirming. Your onboarding is marked complete. This bot cannot verify your Lirunex account or confirm that trades are copying. For setup help, contact @gencouvsupport or @limitessdtrader.',
    replyMarkup: supportMainKeyboard,
    needsAi: false,
  };
}

function noActiveOnboarding(): SupportResponse {
  return {
    input: 'no_active_onboarding',
    text: 'There is no active onboarding step to continue. Tap “Start onboarding” to begin.',
    replyMarkup: supportMainKeyboard,
    needsAi: false,
  };
}

function callbackAction(input: string) {
  const match = /^support:onboarding:(next|current|complete):(\d)$/.exec(input);
  if (match) return {action: match[1], expectedStep: Number(match[2])};
  const simple = /^support:onboarding:(stop|resume)$/.exec(input);
  if (simple) return {action: simple[1], expectedStep: null};
  return null;
}

export async function POST(request: Request) {
  const secret = process.env.GENCOUV_SUPPORT_BOT_WEBHOOK_SECRET ?? '';
  const token = process.env.GENCOUV_SUPPORT_BOT_TOKEN ?? '';
  if (process.env.GENCOUV_SUPPORT_BOT_ENABLED !== 'true' ||
      !/^[A-Za-z0-9_-]{32,256}$/.test(secret) || !/^\d+:[A-Za-z0-9_-]+$/.test(token)) {
    return Response.json({error: 'Support bot disabled'}, {status: 503});
  }
  if (!sameSecret(secret, request.headers.get('x-telegram-bot-api-secret-token') ?? '')) {
    return Response.json({error: 'Unauthorized'}, {status: 401});
  }

  try {
    const raw = await request.text();
    if (raw.length > 100_000) return Response.json({error: 'Payload too large'}, {status: 413});
    const incoming = JSON.parse(raw);
    const update = parseUpdate(incoming);
    if (!update) return Response.json({ignored: true});
    if (update.callbackId) await answerCallback(token, update.callbackId);

    const input = normalizeSupportInput(update.input);
    const callback = update.callbackId ? callbackAction(input) : null;
    let response: SupportResponse;
    let state: OnboardingState | null = null;
    let contextStopButton = true;

    if (callback) {
      const result = await applyOnboardingUpdate(update.chatId, callback.action, callback.expectedStep);
      state = result?.status ? result : await readOnboardingState(update.chatId);
      if (!result?.accepted) {
        response = state?.status === 'active' ? onboardingStepResponse(state.current_step) : state?.status === 'completed' ? completionResponse() : noActiveOnboarding();
      } else if (callback.action === 'stop') {
        response = supportBotResponse('/stop');
        contextStopButton = false;
      } else if (callback.action === 'resume') {
        response = supportBotResponse('/resume');
      } else if (callback.action === 'complete') {
        response = state?.status === 'completed' ? completionResponse() : state?.status === 'active' ? onboardingStepResponse(state.current_step) : noActiveOnboarding();
      } else if (callback.action === 'next' || callback.action === 'current') {
        response = state?.status === 'active' ? onboardingStepResponse(state.current_step) : state?.status === 'completed' ? completionResponse() : noActiveOnboarding();
      } else {
        response = noActiveOnboarding();
      }
    } else if (input === 'onboarding') {
      state = await applyOnboardingUpdate(update.chatId, 'start');
      if (!state?.status) return Response.json({error: 'Onboarding state unavailable'}, {status: 503});
      response = onboardingStepResponse(state.current_step);
    } else if (input === 'next') {
      state = await applyOnboardingUpdate(update.chatId, 'activity');
      if (state?.status === 'active') {
        const stepResponse = onboardingStepResponse(state.current_step);
        response = {...stepResponse, text: `To continue, tap “Next step” below. I won’t advance from a typed message.\n\n${stepResponse.text}`};
      } else if (state?.status === 'completed') {
        response = completionResponse();
      } else {
        response = noActiveOnboarding();
      }
    } else if (input === 'current') {
      const existing = await readOnboardingState(update.chatId);
      if (!existing || existing.status !== 'active') {
        state = existing;
        response = existing?.status === 'completed' ? completionResponse() : noActiveOnboarding();
      } else {
        state = await applyOnboardingUpdate(update.chatId, 'current', existing.current_step);
        response = state?.status === 'active' ? onboardingStepResponse(state.current_step) : state?.status === 'completed' ? completionResponse() : noActiveOnboarding();
      }
    } else if (input === '/stop' || input === '/resume') {
      state = await applyOnboardingUpdate(update.chatId, input === '/stop' ? 'stop' : 'resume');
      response = input === '/resume' && !state?.accepted
        ? state?.status === 'completed' ? completionResponse() : noActiveOnboarding()
        : supportBotResponse(input);
      contextStopButton = input !== '/stop' && Boolean(state?.accepted);
    } else {
      const existing = await readOnboardingState(update.chatId);
      if (existing?.status === 'active' && input !== 'start') {
        state = await applyOnboardingUpdate(update.chatId, 'activity');
      } else {
        state = existing;
      }
      response = supportBotResponse(update.input);
    }

    if (state?.status === 'active' && response.input !== 'onboarding_step') {
      response = addCurrentStepContext(response, state, contextStopButton && !state.reminders_opted_out);
    }

    const delivered = await sendSupportMessage(token, update.chatId, response.text, response.replyMarkup ?? supportMainKeyboard);
    if (!delivered) return Response.json({error: 'Telegram message delivery failed'}, {status: 502});
    return Response.json({success: true});
  } catch {
    return Response.json({error: 'Support bot processing failed'}, {status: 503});
  }
}
