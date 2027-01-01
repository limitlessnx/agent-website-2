export const supportBotWelcome = `Thanks for reaching out!

We are currently running our community push with the Gencouv algo AI trading stack—where we mix disciplined execution with automation ("dem dey mix am"). 🚀🤖
☑️ Please Note! Our bot is not for sale for regular community members and we don’t push bot licenses on you. You only fund and control your own trading account—no upfront bot-sale trap.

Our system has become the structured solution we built for both professionals and non-professionals. After our 2026 breakthrough (20–30%) and the October–December system upgrade that saw over 2000% on early runs, we focus on tight risk discipline rather than blind gambling—with checks in place as we build toward our next community cycle.

We are currently using it to build a massive 3 to 4-month target for ourselves and each of our members.

Here is a quick look at our compounding targets for when you join us:
🟢 $50 Deposit ➡️ Target: $500
🟢 $100 Deposit ➡️ Target: $1,000
🟢 $500 Deposit ➡️ Target: $5,000
🟢 $1,000 Deposit ➡️ Target: $10,000
🟢 $10,000 Deposit ➡️ Target: $100,000

(Note: $50 is the minimum starting access so position sizing has room to breathe for meaningful weekly returns; you can always top up as you go or start with a higher amount to scale.)

📋 HERE IS THE BROKER WE ARE CURRENTLY TRADING WITH:
We are trading with Lirunex—one of the most trusted, regulated brokers that fully accepts our automated system and routes our trades directly onto their A-Book server (direct-to-market liquidity execution). This means there is zero conflict of interest, allowing us to withdraw every profit we make from the platform smoothly and without questions! 🏦

✅ We are also exploring other trusted brokers to keep our options wide open depending on liquidity, routing, and regional fit.

Lirunex 📈
To register: https://client.lirunex.com/auth/signup?partnerId=330505&affiliateId=37122
Kindly use our official link above to sign up with the broker, and make your deposit (minimum deposit is $50).

3️⃣ Once your account is funded, just let us know so we can guide you through setup.

Note: we get a 30% profit split on generated profits only.




3️⃣ Once your account is funded, just let us know To Guide You on How TO set everything up and connect your account directly to the system for you!


And If you prefer to buy and manage your own bot license, just let us know in the DM.
Let me know if you are ready to get started so we can onboard you right away!
$ To Talk with us, below is my contact
- WhatsApp: +3369895363`;

export const supportMainKeyboard = Object.freeze({
  keyboard: [
    [{text: 'Start onboarding'}],
    [{text: 'Ask a question'}],
    [{text: 'Contact LimitlessDTrader'}]
  ],
  resize_keyboard: true,
  is_persistent: true,
  input_field_placeholder: 'Ask about onboarding or copy trading'
});

const lirunexSources = Object.freeze({
  portal: 'https://lirunex.com/client-portal-guide-verify-deposit-trade/',
  copyTrading: 'https://lirunex.com/what-is-copy-trading-follower-and-provider-guide/',
  deposits: 'https://lirunex.com/deposit-withdrawal/',
  accountTypes: 'https://lirunex.com/account-types/',
  fraud: 'https://lirunex.com/fraud-awareness/'
});

export const onboardingSteps = Object.freeze([
  Object.freeze({
    title: 'REGISTER YOUR LIRUNEX ACCOUNT',
    text: `1. Visit the official Lirunex website: https://client.lirunex.com/\n2. Click Register and fill in your details.\n3. Complete the registration process and log in to your account.`
  }),
  Object.freeze({
    title: 'VERIFY YOUR ACCOUNT',
    text: `1. Navigate to your account profile or verification section.\n2. Provide the required personal information.\n3. Upload the requested identification documents.\n4. Complete the verification process and wait for approval.\n\nImportant: Make sure your account is successfully verified before proceeding.`
  }),
  Object.freeze({
    title: 'CREATE YOUR TRADING ACCOUNT',
    text: `1. Once verified, log in to your Lirunex dashboard.\n2. Click the menu button.\n3. Select Accounts.\n4. Choose the option to open a new trading account.\n5. Select Cent Account and complete the account creation process.`
  }),
  Object.freeze({
    title: 'FUND YOUR ACCOUNT',
    text: `You can start with a deposit between $50 and $2,000.\n\nDeposits above $2,000: You can continue with the Cent Account setup or send a DM to @gencouvsupport for assistance with joining the Standard profile.\n\nOnce your Cent Account has been created, you can either:\n• Deposit directly into the trading account you just created, or\n• Deposit into your Lirunex wallet and transfer the funds to your Cent Account.\n\nMake sure you select the correct trading account when funding it. For current payment methods, minimums, timing, and fees, check Lirunex’s official page: ${lirunexSources.deposits}`
  }),
  Object.freeze({
    title: 'CHOOSE YOUR GENCOUV COPY TRADING PROFILE',
    text: `We currently have two profiles available:\n\n1. IRONCLAD\n5% per trade\nSubscribe here:\nhttps://client.lirunex.com/socialtradingstrategydetails?moneyManagerPublishRequestId=8714\n\n2. GENCOUV NEXUS MOON\nMore conservative risk approach per trade.\n2% per trade\nSubscribe here:\nhttps://client.lirunex.com/socialtradingstrategydetails?moneyManagerPublishRequestId=1650\n\nChoose the profile that best aligns with your risk tolerance. Copy trading involves market risk and does not guarantee profit. Lirunex’s guide: ${lirunexSources.copyTrading}`
  }),
  Object.freeze({
    title: 'SUBSCRIBE TO YOUR PREFERRED PROFILE',
    text: `After opening your preferred profile link:\n\n1. Click Subscribe.\n2. Locate the field labelled “If copied lot is lower than 0.01”.\n3. Enter 0.01 in the box.\n4. Select the Cent Account you funded earlier.\n5. Read and accept the terms and conditions.\n6. Click Subscribe to complete the process.`
  }),
  Object.freeze({
    title: 'CONFIRM YOUR SUBSCRIPTION',
    text: `Once you click Subscribe, your account will be reviewed to start copying our algo EA trades.\n\nYou’re now set up!\n\n🚀 WELCOME TO GENCOUV!\n\nLet’s prepare, stay disciplined and approach 2027 with a better trading plan.\n\nNEED HELP WITH REGISTRATION OR SETUP?\nContact our support team on Telegram for more information:\n👉 @limitessdtrader\n👉 @gencouvsupport`
  })
]);

export function normalizeSupportInput(value) {
  if (typeof value !== 'string') return '';
  const input = value.trim().toLowerCase().replace(/\s+/g, ' ');
  const command = /^\/([a-z0-9_]+)(?:@[a-z0-9_]+)?(?:\s+.*)?$/.exec(input)?.[1];
  if (command) {
    if (command === 'start') return 'start';
    if (command === 'menu' || command === 'help') return '/menu';
    if (command === 'stop') return '/stop';
    if (command === 'resume') return '/resume';
    return command;
  }
  const aliases = new Map([
    ['menu', '/menu'], ['back to menu', '/menu'],
    ['start onboarding', 'onboarding'], ['get started', 'onboarding'], ['copy trading onboarding', 'onboarding'],
    ['next step', 'next'], ['continue', 'next'], ['continue onboarding', 'next'],
    ['show current step', 'current'], ['return to my step', 'current'],
    ['ask a question', 'question'],
    ['contact admin', 'support'], ['contact limitlessdtrader', 'support'], ['contact support', 'support'],
    ['community reviews', 'community_reviews'], ['reviews', 'community_reviews'],
    ['stop reminders', '/stop'], ['resume reminders', '/resume']
  ]);
  return aliases.get(input) ?? input;
}

function answerFromLirunex(input) {
  const q = input.toLowerCase();
  if (/\b(exact|specific|regional|account-specific|for my account|my account)\b/.test(q) && /\b(deposits?|withdrawals?|funding|fees?|limits?|minimums?|payment methods?)\b/.test(q)) {
    return `Account-specific or regional payment limits, fees, and processing times vary; I can’t confirm yours. ${lirunexSources.deposits}`;
  }
  if (/\b(password|one.?time|otp|verification code|fraud|scam|domain|legit|genuine|safe link|phishing)\b/.test(q)) {
    return `I can’t verify that link or account. Lirunex domain-verification information: ${lirunexSources.fraud}`;
  }
  if (/\b(withdrawals?|cash ?out|unsubscrib|stop copying)\b/.test(q)) {
    if (/\b(unsubscrib|stop copying)\b/.test(q)) {
      return `Copy-trading followers can unsubscribe from a strategy through their client portal. ${lirunexSources.copyTrading}`;
    }
    return `Withdrawals are handled in the Finance area of the client portal. Available methods, fees, timing, and conditions vary. ${lirunexSources.deposits}`;
  }
  if (/\b(deposits?|fund|funding|minimum|payment methods?|wallet|transfer)\b/.test(q)) {
    return `Deposits and transfers between your Lirunex accounts are handled in the Finance area. Methods, minimums, currencies, fees, and processing times vary. ${lirunexSources.deposits}`;
  }
  if (/\b(cent|standard|account type|account types|live account|demo account|trading account|open an account)\b/.test(q)) {
    return `The Accounts area in the Lirunex client portal is used to open and manage live or demo trading accounts. Availability varies. ${lirunexSources.accountTypes}`;
  }
  if (/\b(verify|verification|verified|kyc|identity|identification|documents)\b/.test(q)) {
    return `Account verification is handled in the profile or verification section of the Lirunex client portal. ${lirunexSources.portal}`;
  }
  if (/\b(copy[- ]?trad(?:e|ing|er|ers)|follower|provider|strategy|strategies|subscribe|copied lot|0\.01)\b/.test(q)) {
    if (/copied lot|\b0\.01\b/.test(q)) {
      return `Lirunex’s copy-trading guide does not specify a value for the copied-lot setting. ${lirunexSources.copyTrading}`;
    }
    return `Copy-trading followers subscribe to a published strategy through an existing Lirunex trading account, and trades are copied to that account. Followers can unsubscribe, and provider fees vary by strategy. ${lirunexSources.copyTrading}`;
  }
  return 'I can’t confirm that.';
}

export function onboardingStepResponse(stepNumber) {
  const step = Math.min(onboardingSteps.length, Math.max(1, Number(stepNumber) || 1));
  const item = onboardingSteps[step - 1];
  const nextButton = step < onboardingSteps.length
    ? {text: 'Next step', callback_data: `support:onboarding:next:${step}`}
    : {text: 'I’ve subscribed', callback_data: 'support:onboarding:complete:7'};
  return {
    input: 'onboarding_step',
    step,
    text: `🚀 HOW TO JOIN GENCOUV COPY TRADING ON LIRUNEX\n\nSTEP ${step} OF 7: ${item.title}\n\n${item.text}`,
    replyMarkup: {inline_keyboard: [[nextButton], [{text: 'Stop reminders', callback_data: 'support:onboarding:stop'}]]},
    needsAi: false
  };
}

export function onboardingResumeMarkup(stepNumber, includeStop = true) {
  const step = Math.min(onboardingSteps.length, Math.max(1, Number(stepNumber) || 1));
  const rows = [[{text: `Show Step ${step}`, callback_data: `support:onboarding:current:${step}`}]];
  if (includeStop) rows.push([{text: 'Stop reminders', callback_data: 'support:onboarding:stop'}]);
  return {inline_keyboard: rows};
}

export function supportBotFollowupText(stepNumber, sequence) {
  const step = Math.min(onboardingSteps.length, Math.max(1, Number(stepNumber) || 1));
  const title = onboardingSteps[step - 1].title.toLowerCase();
  const greeting = sequence === '72h'
    ? 'This is my final onboarding check-in.'
    : 'Just checking in—you can continue whenever you’re ready.';
  return `👋 Your Gencouv onboarding is still at Step ${step} of 7: ${title}.\n\n${greeting} Tap “Return to my step” to see this step again; you’ll stay here until you tap “Next step”. You can ask a question at any time.\n\nSend /stop to stop onboarding reminders. Never share your Lirunex password or verification codes in Telegram.`;
}

export function supportBotResponse(rawInput) {
  const input = normalizeSupportInput(rawInput);
  if (input === 'start' || input === '/menu') {
    return {input, text: supportBotWelcome, replyMarkup: supportMainKeyboard, needsAi: false};
  }
  if (input === 'onboarding') {
    return {input, text: 'I’ll start with Step 1. You’ll receive one step at a time; tap “Next step” when you’re ready to continue.', replyMarkup: supportMainKeyboard, needsAi: false};
  }
  if (input === 'question') {
    return {input, text: 'What would you like to know?', replyMarkup: supportMainKeyboard, needsAi: false};
  }
  if (input === 'support') {
    return {input, text: 'For personal Gencouv help, message LimitlessDTrader at @limitlessdtrader: https://t.me/limitlessdtrader. You can also contact @gencouvsupport. Never send passwords, one-time codes, or identity documents.', replyMarkup: supportMainKeyboard, needsAi: false};
  }
  if (input === 'community_reviews') {
    return {input, text: 'Open the Gencouv community reviews group: https://t.me/+JeGl_Wf2G-oyYTJk', replyMarkup: supportMainKeyboard, needsAi: false};
  }
  if (input === '/stop') {
    return {input, text: 'Okay—I’ll stop onboarding reminders. You can still continue the steps whenever you want. This only affects reminders from this support bot.', replyMarkup: supportMainKeyboard, needsAi: false};
  }
  if (input === '/resume') {
    return {input, text: 'Onboarding reminders are enabled again for your current onboarding. You can stop them at any time with /stop.', replyMarkup: supportMainKeyboard, needsAi: false};
  }
  if (input === 'next' || input === 'current') {
    return {input, text: 'There is no active onboarding step to continue. Tap “Start onboarding” to begin.', replyMarkup: supportMainKeyboard, needsAi: false};
  }
  return {input, text: answerFromLirunex(input), replyMarkup: supportMainKeyboard, needsAi: false};
}
