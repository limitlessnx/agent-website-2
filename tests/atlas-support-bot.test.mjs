import test from 'node:test';
import assert from 'node:assert/strict';
import {links} from '../lib/atlas/conversation.mjs';
import {normalizeSupportInput,supportBotResponse,supportMainKeyboard,supportBotWelcome} from '../lib/atlas/support-bot.mjs';

test('support bot sends the customized introduction on Start within Telegram length limits',()=>{
 const response=supportBotResponse('start');
 assert.equal(response.text,supportBotWelcome);
 assert.match(response.text,/^Thanks for reaching out!/);
 assert.match(response.text,/October–December system upgrade that saw over 2000% on early runs/);
 assert.match(response.text,/\$10,000 Deposit ➡️ Target: \$100,000/);
 assert.match(response.text,/30–35% profit split/);
 assert.match(response.text,/WhatsApp: \+3369895363/);
 assert.ok(response.text.length <= 4096);
 assert.doesNotMatch(response.text,/check the Pinned Messages \/ Community Reviews button first/i);
 assert.doesNotMatch(response.text,/We Only Take 30% Profit Share/);
 assert.deepEqual(response.replyMarkup,supportMainKeyboard);
 assert.deepEqual(response.replyMarkup.keyboard.flat().map(button=>button.text),['Start onboarding','Ask a question','Contact LimitlessDTrader']);
 assert.equal(response.needsAi,false);
});

test('Start onboarding sends the supplied seven-step instructions with both support contacts',()=>{
 assert.equal(normalizeSupportInput('Start onboarding'),'onboarding');
 assert.equal(normalizeSupportInput('Yes, I have an account'),'account');
 assert.equal(normalizeSupportInput('No, I need to register'),'register');
 assert.equal(normalizeSupportInput('Funding completed'),'connect');
 assert.equal(normalizeSupportInput('/help'),'/menu');
 const first=supportBotResponse('Start onboarding');
 assert.match(first.text,/^🚀 HOW TO JOIN GENCOUV COPY TRADING ON LIRUNEX/);
 for(const step of ['STEP 1: REGISTER YOUR LIRUNEX ACCOUNT','STEP 2: VERIFY YOUR ACCOUNT','STEP 3: CREATE YOUR TRADING ACCOUNT','STEP 4: FUND YOUR ACCOUNT','STEP 5: CHOOSE YOUR GENCOUV COPY TRADING PROFILE','STEP 6: SUBSCRIBE TO YOUR PREFERRED PROFILE','STEP 7: CONFIRM YOUR SUBSCRIPTION']) assert.ok(first.text.includes(step),`missing ${step}`);
 assert.ok(first.text.includes('https://client.lirunex.com/'));
 assert.ok(first.text.includes('moneyManagerPublishRequestId=8714'));
 assert.ok(first.text.includes('moneyManagerPublishRequestId=1650'));
 assert.match(first.text,/@gencouvsupport/);
 assert.match(first.text,/@limitessdtrader/);
 assert.ok(first.text.length<=4096,'onboarding fits within Telegram message limits');
 assert.deepEqual(first.replyMarkup,supportMainKeyboard);
 assert.equal(first.needsAi,false);
});

test('registration gives the approved broker link and credential warning',()=>{
 const response=supportBotResponse('No, I need to register');
 assert.ok(response.text.includes(links.registration));
 assert.match(response.text,/Never send passwords, one-time codes or identity documents/);
});

test('contact action directs to the requested human Telegram account',()=>{
 const response=supportBotResponse('Contact LimitlessDTrader');
 assert.match(response.text,/@limitlessdtrader/);
 assert.match(response.text,/https:\/\/t\.me\/limitlessdtrader/);
 assert.doesNotMatch(response.text,/@limitlessn\b/);
 assert.doesNotMatch(response.text,/request has been recorded/i);
});

test('reviews route remains available by direct request and questions get credential-safety guidance',()=>{
 const reviews=supportBotResponse('Community reviews');
 assert.ok(reviews.text.includes(links.reviews));
 const question=supportBotResponse('Ask a question');
 assert.match(question.text,/Never share passwords or verification codes/);
});

test('support bot does not claim to manage Atlas subscriptions',()=>{
 const response=supportBotResponse('/stop');
 assert.match(response.text,/does not manage recurring updates/);
 assert.equal(response.needsAi,false);
});
