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
const menu = [[action('Explore trading systems','strategies')],[action('Getting started','onboarding')],[url('Join community',links.community)],[action('Subscribe to weekly updates','subscribe')],[action('Stop updates','unsubscribe')],[url('Human support',links.support)]];
const risk = 'Copy trading involves risk of significant or total capital loss. Past performance does not guarantee future results.';
export function parseUpdate(update) {
  const msg = update?.message ?? update?.callback_query?.message;
  const from = update?.callback_query?.from ?? msg?.from;
  if (!Number.isSafeInteger(update?.update_id) || msg?.chat?.type !== 'private' || !Number.isSafeInteger(from?.id) || msg.chat.id !== from.id || from.is_bot) return null;
  const input = update.callback_query?.data ?? msg.text ?? '';
  if (typeof input !== 'string') return null;
  const start = /^\/start(?:\s+([A-Za-z0-9_-]{1,64}))?$/.exec(input);
  return {updateId:update.update_id, chatId:from.id, name:String(from.first_name ?? '').slice(0,100), input:start?'start':input.trim().toLowerCase(), source:start?.[1]??null, callbackId:update.callback_query?.id??null};
}
export function reply(input) {
  const base = (text, buttons=menu, changes={}) => ({text,buttons,changes});
  switch(input) {
    case 'start': case '/menu': return base('Welcome to Gencouv! I’m Atlas, your AI community concierge. Explore financial education, our automated gold trading systems, and copy trading. What would you like to explore?');
    case 'strategies': return base('Nexus: $20 minimum, 30% weekly performance fee. Ironclad: $50 minimum, 35% weekly performance fee, higher risk. Both trade gold (XAUUSD). '+risk,[[action('Nexus','nexus'),action('Ironclad','ironclad')],...menu]);
    case 'nexus': return base('Nexus trades gold using automated stops and trailing stops. Minimum $20; weekly performance fee 30%, subject to a high-water mark. '+risk,[[url('Review Myfxbook',links.performance)],[url('Explore strategy',links.nexus)],...menu],{interest:'nexus'});
    case 'ironclad': return base('Ironclad trades gold with higher risk. Minimum $50; weekly performance fee 35%, subject to a high-water mark. Independent Myfxbook verification is pending; ask support for read-only monitoring access. '+risk,[[url('Explore strategy',links.ironclad)],...menu],{interest:'ironclad'});
    case 'onboarding': return base('Do you already have a Lirunex account?',[[action('Yes','account'),action('No','register')],...menu]);
    case 'register': return base('Register using the broker link and complete verification in the official portal. Gencouv receives referral commissions. Never share your password with Atlas.',[[url('Register with Lirunex',links.registration)],[action('Account created','account')],...menu],{stage:'registration_started'});
    case 'account': return base('For amounts below $2,000 Gencouv uses MT5 cent accounts. For $2,000 or more, cent or standard may be available; contact support before using standard. Review the account terms and risks before funding.',[[url('Official account guide','https://lirunex.com/client-portal-guide-verify-deposit-trade/')],[action('Account ready','funding')],...menu],{stage:'account_reported'});
    case 'funding': return base('If you choose to fund your account, use the Finance section of the official Lirunex portal. Never send funds to Atlas. '+risk,[[action('Funding completed','connect')],...menu],{stage:'account_ready_reported'});
    case 'connect': return base('Select your chosen strategy in the official broker portal. Review default settings, fees and risk before subscribing. Rounding copied lots up to 0.01 can increase proportional risk, especially on small accounts. Ask support if unsure.',[[url('Nexus',links.nexus),url('Ironclad',links.ironclad)],[action('Connected successfully','connected')],[url('Support',links.support)],...menu],{stage:'funded_reported'});
    case 'connected': return base('Thanks for letting me know. Your connection is self-reported, not broker verified. Contact support if you need help.',menu,{stage:'connected_reported'});
    case 'subscribe': return base('You are opting into educational follow-ups and weekly performance updates. You can stop them anytime.',menu,{consent:true});
    case 'unsubscribe': case '/stop': return base('You have unsubscribed from recurring updates. You can still use Atlas anytime.',menu,{consent:false});
    case 'fees': return base('Gencouv earns performance fees and broker referral commissions. Prior losses must be recovered before further performance fees apply. Outstanding performance fees must be settled before withdrawing full profits, subject to broker terms.');
    case 'bot': return base('The trading bot is available for $2,000.',[[url('Gencouv website',links.purchase)],...menu]);
    case 'mentorship': return base('Trading mentorship costs $500. Contact our team for details.',[[url('Contact support',links.support)],...menu]);
    default: return base('I can help with trading systems, registration, fees, mentorship and community updates. Choose an option below or contact support.');
  }
}
