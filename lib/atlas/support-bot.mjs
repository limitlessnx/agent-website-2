import {reply} from './conversation.mjs';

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

🟢 Note: Unlike binary/revenue-share schemes that profit when you lose, our community’s win is our win and our loss is our loss—we use a 30–35% profit split on generated profits only.




3️⃣ Once your account is funded, just let us know To Guide You on How TO set everything up and connect your account directly to the system for you!


📈 If you prefer to buy and manage your own bot license, just let us know in the DM.
Let me know if you are ready to get started so we can onboard you right away! 🪙💰 To Talk with us on a Voice Call, below is my contact
📲 WhatsApp: +3369895363`;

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

const onboardingInstructions = `🚀 HOW TO JOIN GENCOUV COPY TRADING ON LIRUNEX

Follow these steps carefully to register, verify your account, fund it and subscribe to your preferred Gencouv trading profile.

STEP 1: REGISTER YOUR LIRUNEX ACCOUNT

1. Visit the official Lirunex website: https://client.lirunex.com/
2. Click Register and fill in your details.
3. Complete the registration process and log in to your account.

STEP 2: VERIFY YOUR ACCOUNT

1. Navigate to your account profile or verification section.
2. Provide the required personal information.
3. Upload the requested identification documents.
4. Complete the verification process and wait for approval.

Important: Make sure your account is successfully verified before proceeding.

STEP 3: CREATE YOUR TRADING ACCOUNT

1. Once verified, log in to your Lirunex dashboard.
2. Click the menu button.
3. Select Accounts.
4. Choose the option to open a new trading account.
5. Select Cent Account and complete the account creation process.

STEP 4: FUND YOUR ACCOUNT

You can start with a deposit between $50 and $2,000.

Deposits above $2,000: You can continue with the Cent Account setup or send a DM to @gencouvsupport for assistance with joining the Standard profile.

Once your Cent Account has been created, you can either:

• Deposit directly into the trading account you just created, or
• Deposit into your Lirunex wallet and transfer the funds to your Cent Account.

Make sure you select the correct trading account when funding it.

STEP 5: CHOOSE YOUR GENCOUV COPY TRADING PROFILE

We currently have two profiles available:

1. IRONCLAD

5% per trade

Subscribe here:
https://client.lirunex.com/socialtradingstrategydetails?moneyManagerPublishRequestId=8714

2. GENCOUV NEXUS MOON

More conservative risk approach per trade.
2% per trade

Subscribe here:
https://client.lirunex.com/socialtradingstrategydetails?moneyManagerPublishRequestId=1650

Choose the profile that best aligns with your risk tolerance.

STEP 6: SUBSCRIBE TO YOUR PREFERRED PROFILE

After opening your preferred profile link:

1. Click Subscribe.
2. Locate the field labelled “If copied lot is lower than 0.01”.
3. Enter 0.01 in the box.
4. Select the Cent Account you funded earlier.
5. Read and accept the terms and conditions.
6. Click Subscribe to complete the process.

STEP 7: CONFIRM YOUR SUBSCRIPTION

Once completed, Once you click subscribe your account will be reviewed to start copying our algo ea trades

You’re now set up!

🚀 WELCOME TO GENCOUV!

Let’s prepare, stay disciplined and approach 2027 with a better trading plan.

NEED HELP WITH REGISTRATION OR SETUP?

Contact our support team on Telegram for more infos

👉 @limitessdtrader`;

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
    ['ask a question', 'question'], ['contact admin', 'support'], ['contact limitlessdtrader', 'support'], ['contact support', 'support'],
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
  if (input === 'onboarding') {
    return {input, text: onboardingInstructions, replyMarkup: supportMainKeyboard, needsAi: false};
  }
  if (input === 'question') {
    return {input, text: 'Send me your question about Gencouv, copy-trading onboarding, or getting set up. I’ll answer what I can; for account-specific help, contact the admin. Never share passwords or verification codes.', replyMarkup: supportMainKeyboard, needsAi: false};
  }
  if (input === 'support') {
    return {input, text: 'For personal help, message LimitlessDTrader at @limitlessdtrader: https://t.me/limitlessdtrader. I can also help with general onboarding questions. Never send passwords, one-time codes, or identity documents.', replyMarkup: supportMainKeyboard, needsAi: false};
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
