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
const menu = [[action('Explore trading systems','strategies')],[action('View trading performance','performance')],[action('Start copy trading','onboarding')],[url('Join community',links.community)],[action('Subscribe to weekly updates','subscribe')],[action('Update preferences','preferences')],[action('Stop updates','unsubscribe')],[action('Ask Atlas a question','question')],[action('Speak to human support','support')]];
const risk = 'Copy trading involves risk of significant or total capital loss. Past performance does not guarantee future results.';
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
  const base = (text, buttons=menu, changes={}) => ({text,buttons,changes,needsAi:false});
  if (/^(?:please\s+)?stop\s+(?:sales|marketing)\s+follow.?ups[.! ]*$/.test(input)) input='pref_performance';
  else if (/^(?:please\s+)?(?:unsubscribe(?:\s+me)?|stop(?:\s+sending\s+me)?\s+(?:(?:sales|marketing)\s+)?(?:updates|messages|follow.?ups)|do not (?:message|contact) me|no more (?:updates|messages))[.! ]*$/.test(input)) input='unsubscribe';
  // Only informational requests are classified here. State-changing actions require
  // explicit menu callbacks or exact commands, not a keyword in a longer message.
  if (!['start','strategies','nexus','ironclad','onboarding','register','account','funding','connect','connected','subscribe','unsubscribe','preferences','pref_standard','pref_performance','fees','bot','mentorship','performance','question','support','request_bot','request_mentorship','/menu','/stop'].includes(input)) {
    if (/\b(fee|fees|commission|commissions|high.water mark)\b/.test(input)) input='fees';
    else if (/\b(withdraw|withdrawal|withdrawals)\b/.test(input)) input='withdrawals';
    else if (/\b(risk|risks|safe|guarantee|guaranteed)\b/.test(input)) input='risks';
    else if (/\bperformance\b/.test(input)) input='performance';
    else if (/\bmentorship\b/.test(input)) input='mentorship';
  }
  switch(input) {
    case 'start': case '/menu': {
      const resume = {
        onboarding_started: ['You previously started onboarding. Let’s continue with your Lirunex account.', 'onboarding'],
        registration_started: ['You previously started registration. You can continue when ready.', 'register'],
        account_reported: ['You previously reported having an account. Continue with account setup.', 'account'],
        account_ready_reported: ['You previously reported your account was ready. Continue with funding guidance.', 'funding'],
        funded_reported: ['You previously reported funding. Continue with strategy subscription.', 'connect'],
        connected_reported: ['You previously reported a connection; it has not been independently verified. Ask support if you need help.', null],
      }[memory?.stage];
      if (resume) return base('Welcome back. '+resume[0], resume[1] ? [[action('Continue onboarding',resume[1])],...menu] : menu);
      return base('Welcome to Gencouv! I’m Atlas, your AI community concierge. Explore financial education, our automated gold trading systems, and copy trading. What would you like to explore?');
    }
    case 'strategies': return base('Nexus: $20 minimum, 30% weekly performance fee. Ironclad: $50 minimum, 35% weekly performance fee, higher risk. Both trade gold (XAUUSD). '+risk,[[action('Nexus','nexus'),action('Ironclad','ironclad')],...menu]);
    case 'nexus': return base('Nexus trades gold using automated stops and trailing stops. Minimum $20; weekly performance fee 30%, subject to a high-water mark. '+risk,[[url('Review Myfxbook',links.performance)],[url('Explore strategy',links.nexus)],...menu],{interest:'nexus'});
    case 'ironclad': return base('Ironclad trades gold with higher risk. Minimum $50; weekly performance fee 35%, subject to a high-water mark. Independent Myfxbook verification is pending. '+risk,[[url('Explore strategy',links.ironclad)],...menu],{interest:'ironclad'});
    case 'performance': return base('Review the independently tracked Nexus history, including losses and drawdowns, on Myfxbook. Independent Myfxbook verification for Ironclad is pending. '+risk,[[url('Nexus performance',links.performance)],...menu]);
    case 'question': return base('Type your question here. I can help with the systems, fees, withdrawals, risks and getting started. For a question I cannot answer, please contact human support.');
    case 'risks': return base('Both systems trade XAUUSD and use stop-loss and trailing-stop mechanisms, but those controls cannot guarantee capital protection. '+risk);
    case 'withdrawals': return base('You can stop copying at any time. Outstanding performance fees must be settled before withdrawing all generated profits, subject to broker terms. Please check current withdrawal conditions in the official broker portal.');
    case 'onboarding': return base('Do you already have a Lirunex account?',[[action('Yes','account'),action('No','register')],...menu],{stage:'onboarding_started'});
    case 'register': return base('Register using the broker link and complete identity verification in the official broker portal. Gencouv receives referral commissions. Never send passwords, one-time codes or identity documents to Atlas or through Telegram.',[[url('Register with Lirunex',links.registration)],[action('Account created','account')],...menu],{stage:'registration_started'});
    case 'account': return base('In the official Lirunex portal, open Accounts to create your MT5 trading account. For amounts below $2,000 Gencouv uses cent accounts. For $2,000 or more, cent or standard may be available; contact support before using standard. Review the account terms and risks before funding.',[[url('Official account guide','https://lirunex.com/client-portal-guide-verify-deposit-trade/')],[action('Account ready','funding')],...menu],{stage:'account_reported'});
    case 'funding': return base('If you choose to fund your account, use the Finance section of the official Lirunex portal. Never send funds to Atlas. '+risk,[[action('Funding completed','connect')],...menu],{stage:'account_ready_reported'});
    case 'connect': return base('Select your chosen strategy in the official broker portal. Leave copy settings at their defaults unless Gencouv approves a change. The minimum copied lot setting is 0.01; rounding up can increase proportional risk, especially on small accounts. Review fees and risks before subscribing, and ask support if unsure.',[[url('Nexus',links.nexus),url('Ironclad',links.ironclad)],[action('Connected successfully','connected')],[url('Support',links.support)],...menu],{stage:'funded_reported'});
    case 'connected': return base('Thanks for letting me know. Your connection is self-reported, not broker verified. Contact support if you need help.',menu,{stage:'connected_reported'});
    case 'subscribe': return base('You are opting into educational follow-ups and weekly performance updates. You can stop them anytime.',menu,{consent:true});
    case 'unsubscribe': case '/stop': return base('You have unsubscribed from recurring updates. You can still use Atlas anytime.',menu,{consent:false});
    case 'preferences': return base('Choose which recurring updates you want. Changing this setting does not subscribe you; use Subscribe to weekly updates to opt in.',[[action('Standard follow-ups','pref_standard')],[action('Performance updates only','pref_performance')],[action('Stop all updates','unsubscribe')],...menu]);
    case 'pref_standard': return base('Your preference is standard follow-ups and approved performance updates, if you have opted in. Send /stop to stop all recurring updates.',menu,{preference:'standard'});
    case 'pref_performance': return base('Your preference is approved performance updates only, if you have opted in. Send /stop to stop all recurring updates.',menu,{preference:'performance_only'});
    case 'fees': return base('Gencouv earns performance fees and broker referral commissions. Prior losses must be recovered before further performance fees apply. Outstanding performance fees must be settled before withdrawing full profits, subject to broker terms.');
    case 'support': return base('Your request for help has been recorded. You can also contact support directly.',[[url('Contact support',links.support)],...menu],{event:'human_requested'});
    case 'bot': return base('The trading bot is available for $2,000.',[[url('Gencouv website',links.purchase)],[action('Ask about purchasing','request_bot')],...menu]);
    case 'request_bot': return base('Your request has been recorded. You can also contact support directly about purchasing the trading bot.',[[url('Contact support',links.support)],...menu],{event:'bot_requested'});
    case 'mentorship': return base('Trading mentorship costs $500. Contact our team for details.',[[action('Request mentorship','request_mentorship')],[url('Contact support',links.support)],...menu]);
    case 'request_mentorship': return base('Your mentorship request has been recorded. You can also contact support directly.',[[url('Contact support',links.support)],...menu],{event:'mentorship_requested'});
    default: return {...base('I can help with trading systems, registration, fees, mentorship and community updates. Choose an option below or contact support.'),needsAi:true};
  }
}
