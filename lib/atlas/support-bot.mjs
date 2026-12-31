import {links, reply} from './conversation.mjs';

export const supportBotWelcome = `Hey, I’m LimitlessDTrader’s Telegram assistant. I’m here to answer your questions, guide you through onboarding, and help you become part of the Gencouv community. Message me whenever you need a hand—let’s learn and grow together. Trading involves risk, and results aren’t guaranteed.`;

export const supportMainKeyboard = Object.freeze({
  keyboard: [
    [{text: 'Start onboarding'}],
    [{text: 'Ask a question'}, {text: 'Contact Admin'}],
    [{text: 'Community reviews'}]
  ],
  resize_keyboard: true,
  is_persistent: true,
  input_field_placeholder: 'Ask about onboarding or copy trading'
});

const onboardingKeyboards = {
  onboarding: [[{text: 'Yes, I have an account'}, {text: 'No, I need to register'}], [{text: 'Menu'}]],
  register: [[{text: 'Account created'}], [{text: 'Menu'}]],
  account: [[{text: 'Account ready'}], [{text: 'Menu'}]],
  funding: [[{text: 'Funding completed'}], [{text: 'Menu'}]],
  connect: [[{text: 'Connected successfully'}], [{text: 'Menu'}]]
};

export function normalizeSupportInput(value) {
  if (typeof value !== 'string') return '';
  const input = value.trim().toLowerCase().replace(/\s+/g, ' ');
  const command = /^\/([a-z0-9_]+)(?:@[a-z0-9_]+)?(?:\s+.*)?$/.exec(input)?.[1];
  if (command) {
    if (command === 'start') return 'start';
    if (command === 'menu' || command === 'help') return '/menu';
    return command;
  }
  const aliases = new Map([
    ['menu', '/menu'], ['back to menu', '/menu'],
    ['start onboarding', 'onboarding'], ['get started', 'onboarding'], ['copy trading onboarding', 'onboarding'],
    ['yes, i have an account', 'account'], ['yes i have an account', 'account'],
    ['no, i need to register', 'register'], ['no i need to register', 'register'],
    ['account created', 'account'], ['account ready', 'funding'],
    ['funding completed', 'connect'], ['connected successfully', 'connected'],
    ['ask a question', 'question'], ['contact admin', 'support'], ['contact support', 'support'],
    ['community reviews', 'community_reviews'], ['reviews', 'community_reviews']
  ]);
  return aliases.get(input) ?? input;
}

function appendUrlButtons(text, buttons) {
  const urls = (buttons ?? []).flatMap(row => row)
    .filter(button => typeof button?.url === 'string' && /^https:\/\//.test(button.url))
    .map(button => `${button.text}: ${button.url}`);
  return urls.length ? `${text}\n\n${urls.join('\n')}` : text;
}

export function supportBotResponse(rawInput) {
  const input = normalizeSupportInput(rawInput);
  if (input === 'start' || input === '/menu') {
    return {input, text: supportBotWelcome, replyMarkup: supportMainKeyboard, needsAi: false};
  }
  if (input === 'question') {
    return {input, text: 'Send me your question about Gencouv, copy-trading onboarding, or getting set up. I’ll answer what I can; for account-specific help, contact the admin. Never share passwords or verification codes.', replyMarkup: supportMainKeyboard, needsAi: false};
  }
  if (input === 'support') {
    return {input, text: `For personal help, message LimitlessDTrader at ${links.support.replace('https://t.me/', '@')}. I can also help with general onboarding questions. Never send passwords, one-time codes, or identity documents.`, replyMarkup: supportMainKeyboard, needsAi: false};
  }
  if (['subscribe', 'unsubscribe', 'stop', 'preferences', 'pref_standard', 'pref_performance'].includes(input)) {
    return {input, text: 'This support bot does not manage recurring updates. Use the Atlas bot to manage update preferences. You can still ask me questions or get onboarding help.', replyMarkup: supportMainKeyboard, needsAi: false};
  }
  const answer = reply(input);
  if (answer.needsAi) {
    return {input, text: 'I don’t have a confirmed answer for that yet. Please rephrase your question or contact the admin for personal assistance. Never share passwords or verification codes.', replyMarkup: supportMainKeyboard, needsAi: true};
  }
  return {
    input,
    text: appendUrlButtons(answer.text, answer.buttons),
    replyMarkup: {keyboard: onboardingKeyboards[input] ?? supportMainKeyboard.keyboard, resize_keyboard: true, is_persistent: true, input_field_placeholder: 'Ask about onboarding or copy trading'},
    needsAi: false
  };
}
