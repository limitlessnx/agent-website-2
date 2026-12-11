import {links} from './conversation.mjs';

export function followupText(kind, stage, interest, community = 'unknown') {
  let text;
  if (kind === 'day1') {
    if (stage === 'funded_reported') text = 'How is strategy selection going? I can help you review the subscription steps in the official broker portal.';
    else if (stage === 'account_ready_reported') text = 'How is your Lirunex account setup going? I can explain the funding steps in the official broker portal.';
    else if (stage === 'account_reported') text = 'Would you like help creating the MT5 trading account in your Lirunex portal?';
    else if (stage === 'registration_started') text = 'Would you like help with registration and verification in the official Lirunex portal?';
    else if (interest === 'nexus') text = 'How are you finding the Nexus information? I can explain its fees, risks, or onboarding steps.';
    else if (interest === 'ironclad') text = 'How are you finding the Ironclad information? I can explain its higher risk, fees, or onboarding steps.';
    else if (community === 'not_member') text = 'Would you like to join the Gencouv community? '+links.community;
    else if (community === 'member') text = 'Thanks for being part of the community. Would you like to explore how the trading systems work?';
    else text = 'Just checking in. Would you like help exploring the systems or joining the community? '+links.community;
  } else if (kind === 'day3') {
    text = 'A copy trading reminder: past performance does not predict future results, and you could lose some or all of your capital. Stop-loss and trailing-stop mechanisms do not guarantee protection. Review the risks and fees before deciding.';
  } else {
    text = 'Would you like help with Lirunex onboarding or choosing a system? Reply here or contact our team: '+links.support;
  }
  return text+'\n\nSend /stop to stop recurring updates.';
}
