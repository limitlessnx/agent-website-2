import test from 'node:test';
import assert from 'node:assert/strict';
import {links} from '../lib/atlas/conversation.mjs';
import {normalizeSupportInput,supportBotResponse,supportMainKeyboard} from '../lib/atlas/support-bot.mjs';

test('support bot opens with the approved personal welcome and useful quick actions',()=>{
 const response=supportBotResponse('start');
 assert.match(response.text,/LimitlessDTrader’s Telegram assistant/);
 assert.match(response.text,/guide you through onboarding/);
 assert.match(response.text,/Trading involves risk/);
 assert.deepEqual(response.replyMarkup,supportMainKeyboard);
 assert.equal(response.needsAi,false);
});

test('quick replies and slash commands map into the existing onboarding steps',()=>{
 assert.equal(normalizeSupportInput('Start onboarding'),'onboarding');
 assert.equal(normalizeSupportInput('Yes, I have an account'),'account');
 assert.equal(normalizeSupportInput('No, I need to register'),'register');
 assert.equal(normalizeSupportInput('Funding completed'),'connect');
 assert.equal(normalizeSupportInput('/help'),'/menu');
 const first=supportBotResponse('Start onboarding');
 assert.match(first.text,/Do you already have a Lirunex account/);
 assert.deepEqual(first.replyMarkup.keyboard[0].map(button=>button.text),['Yes, I have an account','No, I need to register']);
});

test('registration gives the approved broker link and credential warning',()=>{
 const response=supportBotResponse('No, I need to register');
 assert.ok(response.text.includes(links.registration));
 assert.match(response.text,/Never send passwords, one-time codes or identity documents/);
});

test('admin escalation directs to the human admin without claiming a request was recorded',()=>{
 const response=supportBotResponse('Contact Admin');
 assert.match(response.text,/@limitlessn/);
 assert.doesNotMatch(response.text,/request has been recorded/i);
});

test('reviews route opens the review group and questions get credential-safety guidance',()=>{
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
