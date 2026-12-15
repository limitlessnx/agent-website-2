export const links = Object.freeze({
  community: 'https://t.me/Tradewithgencouv',
  registration: 'https://client.lirunex.com/auth/signup?partnerId=330505&affiliateId=37122',
  nexus: 'https://client.lirunex.com/socialtradingstrategydetails?moneyManagerPublishRequestId=1650',
  ironclad: 'https://client.lirunex.com/socialtradingstrategydetails?moneyManagerPublishRequestId=8714',
  performance: 'https://www.myfxbook.com/portfolio/gencouv-nexus/12246067',
  support: 'https://t.me/limitlessn',
  purchase: 'https://gencouv.com'
});
const action = (text, callback_data) => ({text, callback_data});
const url = (text, url) => ({text, url});
const back = () => [[action('← Back to Menu','menu:main')]];
const mainMenu = [
  [url('Join Community',links.community)],
  [action('AI Systems & Compounding Tools','menu:systems')],
  [action('See Live Results & Case Studies','menu:results')],
  [action('Get a Free Starter Breakdown','menu:starter')],
  [action('Ask Atlas a question','menu:support')]
];
const risk = 'Copy trading involves risk of significant or total capital loss. Past performance does not guarantee future results.';
const isMenuAction = (input) => /^menu:(?:main|systems|results|starter|support)$/.test(input);
const legacyActions = ['start','strategies','nexus','ironclad','onboarding','register','account','funding','connect','connected','subscribe','unsubscribe','preferences','pref_standard','pref_performance','fees','bot','mentorship','performance','question','support','request_bot','request_mentorship','/menu','/stop'];

export function isComplexQuestion(input) {
  const categories=[/\b(fee|fees|commission|commissions)\b/,/\b(risk|risks|safe|guarantee)\b/,/\b(withdraw|withdrawal|withdrawals)\b/,/\b(nexus|ironclad|performance|strategy|strategies)\b/,/\b(account|register|registration|funding|onboarding)\b/];
  return typeof input==='string' && input.length>=15 && categories.filter(pattern=>pattern.test(input)).length>=2;
}
export function parseUpdate(update) {
  const msg = update?.message ?? update?.callback_query?.message;
  const from = update?.callback_query?.from ?? msg?.from;
  if (!Number.isSafeInteger(update?.update_id) || msg?.chat?.type !== 'private' || !Number.isSafeInteger(from?.id) || msg.chat.id !== from.id || from.is_bot) return null;
  const input = update.callback_query?.data ?? msg.text ?? '';
  if (typeof input !== 'string') return null;
  const start = /^\/start(?:\s+([A-Za-z0-9_-]{1,64}))?$/.exec(input);
  const username = typeof from.username === 'string' && /^[A-Za-z0-9_]{1,32}$/.test(from.username) ? from.username : null;
  return {updateId:update.update_id, chatId:from.id, name:String(from.first_name ?? '').slice(0,100), username, input:start?'start':input.trim().toLowerCase(), source:start?.[1]??null, callbackId:update.callback_query?.id??null};
}
/** @param {string} input @param {{stage: string} | null} [memory] */
export function reply(input, memory = null) {
  const base = (text, buttons=mainMenu, changes={}) => ({text,buttons,changes,needsAi:false});
  if (/^(?:please\s+)?stop\s+(?:sales|marketing)\s+follow.?ups[.! ]*$/.test(input)) input='pref_performance';
  else if (/^(?:please\s+)?(?:unsubscribe(?:\s+me)?|stop(?:\s+sending\s+me)?\s+(?:(?:sales|marketing)\s+)?(?:updates|messages|follow.?ups)|do not (?:message|contact) me|no more (?:updates|messages))[.! ]*$/.test(input)) input='unsubscribe';
  // Only informational requests are classified here. State-changing actions require
  // explicit menu callbacks or exact commands, not a keyword in a longer message.
  if (!legacyActions.includes(input) && !isMenuAction(input)) {
    if (/\b(fee|fees|commission|commissions|high.water mark)\b/.test(input)) input='fees';
    else if (/\b(withdraw|withdrawal|withdrawals)\b/.test(input)) input='withdrawals';
    else if (/\b(risk|risks|safe|guarantee|guaranteed)\b/.test(input)) input='risks';
    else if (/\bperformance\b/.test(input)) input='performance';
    else if (/\bmentorship\b/.test(input)) input='mentorship';
  }
  switch(input) {
    case 'start': {
      return base('Welcome to Gencouv. 👋\n\nConnect with a circle of builders, thinkers, and investors exploring practical AI systems, new income opportunities, and smart ways to compound capital over time.\n\nJump straight into the community chat or explore what we\'re building below:',[[url('Join Community',links.community)],[action('See Menu','menu:main')]],{consent:true});
    }
    case 'menu:main':
      return base('Explore the Gencouv Ecosystem\n\nChoose where you\'d like to start—whether you want to learn how our AI systems work, see live performance, or ask a question:',mainMenu);
    case 'menu:systems':
      return base('AI Systems & Compounding Tools\n\nExplore our gold-trading systems, review the risks, or start the copy-trading onboarding flow.',[
        [action('Explore Nexus','nexus'),action('Explore Ironclad','ironclad')],
        [action('Start copy trading','onboarding')],
        ...back()
      ]);
    case 'menu:results':
      return base('See Live Results & Case Studies\n\nReview the independently tracked Nexus history, including losses and drawdowns. Independent Myfxbook verification for Ironclad is pending. '+risk,[
        [url('Nexus performance',links.performance)],
        [action('Explore AI systems','menu:systems')],
        ...back()
      ]);
    case 'menu:starter':
      return base('Get a Free Starter Breakdown\n\nStart with a concise, zero-commitment overview of the Gencouv ecosystem: explore the systems, review independently tracked performance, and ask questions before deciding whether copy trading is right for you.',[
        [action('Explore AI systems','menu:systems')],
        [action('See live results','menu:results')],
        [action('Start copy-trading onboarding','onboarding')],
        ...back()
      ]);
    case 'menu:support':
      return base('Ask Atlas / Menu Settings\n\nGet help, manage your weekly updates, or contact human support. You can stop recurring messages at any time.',[
        [action('Ask Atlas a question','question')],
        [action('Speak to human support','support')],
        [action('Subscribe to weekly updates','subscribe')],
        [action('Update preferences','preferences')],
        [action('Stop updates','unsubscribe')],
        ...back()
      ]);
    case '/menu': return reply('menu:main', memory);
    case 'strategies': return reply('menu:systems', memory);
    case 'nexus': return base('Nexus trades gold using automated stops and trailing stops. '+risk,[[url('Review Myfxbook',links.performance)],[url('Explore strategy',links.nexus),action('← Back to Systems','menu:systems')]],{interest:'nexus'});
    case 'ironclad': return base('Ironclad trades gold with higher risk. Independent Myfxbook verification is pending. '+risk,[[url('Explore strategy',links.ironclad),action('← Back to Systems','menu:systems')]],{interest:'ironclad'});
    case 'performance': return reply('menu:results', memory);
    case 'question': return {...base('Type your question here. I can help with the systems, fees, withdrawals, risks and getting started. For a question I cannot answer, please contact human support.'),needsAi:true};
    case 'risks': return base('Both systems trade XAUUSD and use stop-loss and trailing-stop mechanisms, but those controls cannot guarantee capital protection. '+risk);
    case 'withdrawals': return base('For withdrawals or stopping copy trading, check the instructions in the official broker portal or contact support.');
    case 'onboarding': return base('Do you already have a Lirunex account?',[[action('Yes','account'),action('No','register')],...back()],{stage:'onboarding_started'});
    case 'register': return base('Register using the broker link and complete identity verification in the official broker portal. Gencouv receives referral commissions. Never send passwords, one-time codes or identity documents to Atlas or through Telegram.',[[url('Register with Lirunex',links.registration)],[action('Account created','account')],...back()],{stage:'registration_started'});
    case 'account': return base('Use the official Lirunex account guide to review the available MT5 account types. Ask support if you need help reviewing the options.',[[url('Official account guide','https://lirunex.com/client-portal-guide-verify-deposit-trade/')],[action('Account ready','funding')],...back()],{stage:'account_reported'});
    case 'funding': return base('If you choose to fund your account, use the Finance section of the official Lirunex portal. Never send funds to Atlas. '+risk,[[action('Funding completed','connect')],...back()],{stage:'account_ready_reported'});
    case 'connect': return base('You can review each strategy and its risks in the official broker portal. Ask support if you need help understanding a setting before making any changes.',[[url('Nexus',links.nexus),url('Ironclad',links.ironclad)],[action('Connected successfully','connected')],[url('Support',links.support)],...back()],{stage:'funded_reported'});
    case 'connected': return base('Thanks for letting me know. Your connection is self-reported, not broker verified. Contact support if you need help.',[[action('Back to Menu','menu:main')]],{stage:'connected_reported'});
    case 'subscribe': return base('You are subscribed to educational follow-ups and weekly performance updates. You can stop them anytime.',[[action('Update preferences','preferences')],[action('Stop updates','unsubscribe')],...back()],{consent:true});
    case 'unsubscribe': case '/stop': return base('You have unsubscribed from recurring updates. You can still use Atlas anytime.',[[action('Resubscribe to updates','subscribe')],...back()],{consent:false});
    case 'preferences': return base('Choose which recurring updates you want. You are already subscribed when you start Atlas; use Stop updates to opt out.',[[action('Standard follow-ups','pref_standard')],[action('Performance updates only','pref_performance')],[action('Stop all updates','unsubscribe')],...back()]);
    case 'pref_standard': return base('Your preference is standard follow-ups and approved performance updates. Send /stop to stop all updates.',[[action('Back to settings','menu:support')]],{preference:'standard'});
    case 'pref_performance': return base('Your preference is approved performance updates only. Send /stop to stop all updates.',[[action('Back to settings','menu:support')]],{preference:'performance_only'});
    case 'fees': return base('Gencouv’s trading bot is USD 2,000 and trading mentorship is USD 500. Ask Gencouv support for current Gencouv strategy fees in writing before deciding whether to copy.');
    case 'support': return base('Your request for help has been recorded. You can also contact support directly.',[[url('Contact support',links.support),action('Back to settings','menu:support')]],{event:'human_requested'});
    case 'bot': return base('The trading bot is available for $2,000.',[[url('Gencouv website',links.purchase)],[action('Ask about purchasing','request_bot')],...back()]);
    case 'request_bot': return base('Your request has been recorded. You can also contact support directly about purchasing the trading bot.',[[url('Contact support',links.support),action('Back to settings','menu:support')]],{event:'bot_requested'});
    case 'mentorship': return base('Trading mentorship costs $500. Contact our team for details.',[[action('Request mentorship','request_mentorship')],[url('Contact support',links.support)],...back()]);
    case 'request_mentorship': return base('Your mentorship request has been recorded. You can also contact support directly.',[[url('Contact support',links.support),action('Back to settings','menu:support')]],{event:'mentorship_requested'});
    default: return {...base('I can help with trading systems, registration, fees, mentorship and community updates. Choose an option below or contact support.'),needsAi:true};
  }
}
