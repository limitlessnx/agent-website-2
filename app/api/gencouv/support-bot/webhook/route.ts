import {timingSafeEqual} from 'node:crypto';
import {parseUpdate, reply, isComplexQuestion} from '@/lib/atlas/conversation.mjs';
import {classifyAtlasQuestion} from '@/lib/atlas/ai-routing';
import {supportBotResponse, supportMainKeyboard} from '@/lib/atlas/support-bot.mjs';

export const runtime = 'nodejs';
export const maxDuration = 30;

function sameSecret(expected: string, received: string) {
  const left = Buffer.from(expected);
  const right = Buffer.from(received);
  return left.length === right.length && timingSafeEqual(left, right);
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
    if (!update || update.callbackId) return Response.json({ignored: true});

    const response = supportBotResponse(update.input);
    let text = response.text;
    let replyMarkup = response.replyMarkup;
    const isFreeTextQuestion = response.needsAi || isComplexQuestion(response.input);
    if (isFreeTextQuestion && process.env.GENCOUV_ATLAS_AI_ENABLED === 'true') {
      const result = await classifyAtlasQuestion(update.input, update.updateId, update.chatId, null);
      if (result) {
        const selected = result.intents.length > 1 ? result.intents.filter(intent => intent !== 'question') : result.intents;
        if (selected.length && !(selected.length === 1 && selected[0] === 'question')) {
          const answers = selected.map(intent => reply(intent));
          const openings = {direct: 'Here’s what to know.', reassuring: 'I can help with that.', curious: 'Let’s take these one at a time.'};
          text = [openings[result.opening], ...answers.map(answer => {
            const urls = answer.buttons.flatMap(row => row).filter(button => 'url' in button && /^https:\/\//.test(button.url)).map(button => `${button.text}: ${button.url}`);
            return urls.length ? `${answer.text}\n\n${urls.join('\n')}` : answer.text;
          })].join('\n\n');
          replyMarkup = supportMainKeyboard;
        }
      }
    }

    const sent = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      cache: 'no-store',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({chat_id: update.chatId, text, reply_markup: replyMarkup, link_preview_options: {is_disabled: true}}),
      signal: AbortSignal.timeout(10_000)
    });
    const result = await sent.json() as {ok?: boolean};
    if (!sent.ok || result.ok !== true) return Response.json({error: 'Telegram message delivery failed'}, {status: 502});
    return Response.json({success: true});
  } catch {
    return Response.json({error: 'Support bot processing failed'}, {status: 503});
  }
}
