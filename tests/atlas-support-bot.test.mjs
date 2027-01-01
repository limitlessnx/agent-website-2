import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeSupportInput,supportBotResponse,supportMainKeyboard,supportBotWelcome,onboardingSteps,onboardingStepResponse,supportBotFollowupText} from '../lib/atlas/support-bot.mjs';

const actionAcceptanceMigration = readFileSync(new URL('../supabase/migrations/20261231143215_gencouv_support_bot_action_acceptance.sql', import.meta.url), 'utf8');

test('support bot sends the customized introduction on Start within Telegram length limits',()=>{
 const response=supportBotResponse('start');
 assert.equal(response.text,supportBotWelcome);
 assert.match(response.text,/^Thanks for reaching out!/);
 assert.match(response.text,/October–December system upgrade that saw over 2000% on early runs/);
 assert.match(response.text,/\$10,000 Deposit ➡️ Target: \$100,000/);
 assert.match(response.text,/\nNote: we get a 30% profit split on generated profits only\./);
 assert.doesNotMatch(response.text,/🟢 Note: we get/);
 assert.match(response.text,/WhatsApp: \+3369895363/);
 assert.ok(response.text.length <= 4096);
 assert.doesNotMatch(response.text,/check the Pinned Messages \/ Community Reviews button first/i);
 assert.doesNotMatch(response.text,/30–35% profit split/);
 assert.match(response.text,/And If you prefer to buy and manage your own bot license, just let us know in the DM\./);
 assert.match(response.text,/Let me know if you are ready to get started so we can onboard you right away!\n\$ To Talk with us, below is my contact\n- WhatsApp: \+3369895363/);
 assert.deepEqual(response.replyMarkup,supportMainKeyboard);
 assert.deepEqual(response.replyMarkup.keyboard.flat().map(button=>button.text),['Start onboarding','Ask a question','Contact LimitlessDTrader']);
 assert.equal(response.needsAi,false);
});

test('Start onboarding returns only Step 1 and a Next step action',()=>{
 assert.equal(normalizeSupportInput('Start onboarding'),'onboarding');
 assert.equal(normalizeSupportInput('Next step'),'next');
 assert.equal(normalizeSupportInput('/help'),'/menu');
 const start=supportBotResponse('Start onboarding');
 const step=onboardingStepResponse(1);
 assert.match(start.text,/one step at a time/i);
 assert.match(step.text,/STEP 1 OF 7: REGISTER YOUR LIRUNEX ACCOUNT/);
 assert.ok(step.text.includes('https://client.lirunex.com/'));
 assert.doesNotMatch(step.text,/STEP 2|STEP 3|STEP 4|STEP 5|STEP 6|STEP 7/);
 assert.deepEqual(step.replyMarkup.inline_keyboard[0][0],{text:'Next step',callback_data:'support:onboarding:next:1'});
 assert.equal(onboardingSteps.length,7);
});

test('seven separate steps preserve every user-provided link, setting and support handle',()=>{
 const rendered=onboardingSteps.map((_,index)=>onboardingStepResponse(index+1).text).join('\n');
 for(const step of ['STEP 1 OF 7: REGISTER YOUR LIRUNEX ACCOUNT','STEP 2 OF 7: VERIFY YOUR ACCOUNT','STEP 3 OF 7: CREATE YOUR TRADING ACCOUNT','STEP 4 OF 7: FUND YOUR ACCOUNT','STEP 5 OF 7: CHOOSE YOUR GENCOUV COPY TRADING PROFILE','STEP 6 OF 7: SUBSCRIBE TO YOUR PREFERRED PROFILE','STEP 7 OF 7: CONFIRM YOUR SUBSCRIPTION']) assert.ok(rendered.includes(step),`missing ${step}`);
 for(const value of ['between $50 and $2,000','@gencouvsupport','moneyManagerPublishRequestId=8714','moneyManagerPublishRequestId=1650','5% per trade','2% per trade','If copied lot is lower than 0.01','Enter 0.01','@limitessdtrader']) assert.ok(rendered.includes(value),`missing ${value}`);
 for(let step=1;step<=7;step++) assert.ok(onboardingStepResponse(step).text.length<=4096,`Step ${step} exceeds Telegram limit`);
 assert.deepEqual(onboardingStepResponse(7).replyMarkup.inline_keyboard[0][0],{text:'I’ve subscribed',callback_data:'support:onboarding:complete:7'});
});

test('contact action directs to the requested human Telegram account',()=>{
 const response=supportBotResponse('Contact LimitlessDTrader');
 assert.match(response.text,/@limitlessdtrader/);
 assert.match(response.text,/https:\/\/t\.me\/limitlessdtrader/);
 assert.doesNotMatch(response.text,/@limitlessn\b/);
 assert.doesNotMatch(response.text,/request has been recorded/i);
});

test('off-step answers are direct, factual, linked to relevant Lirunex pages, and do not invoke AI',()=>{
 const answer=supportBotResponse('How do deposits work?');
 assert.match(answer.text,/Finance area/);
 assert.match(answer.text,/methods, minimums, currencies, fees, and processing times vary/i);
 assert.match(answer.text,/https:\/\/lirunex\.com\/deposit-withdrawal\//);
 assert.equal(answer.needsAi,false);
 const copy=supportBotResponse('How does copy trading work?');
 assert.match(copy.text,/existing Lirunex trading account/);
 assert.match(copy.text,/provider fees vary by strategy/);
 assert.doesNotMatch(copy.text,/review the strategy|no guaranteed profit|market risk/i);
 assert.match(copy.text,/https:\/\/lirunex\.com\/what-is-copy-trading-follower-and-provider-guide\//);
});

test('uncertain off-step questions get a short uncertainty answer without exposing response rules',()=>{
 const response=supportBotResponse('What is my exact regional withdrawal limit?');
 assert.match(response.text,/can’t confirm yours/i);
 assert.doesNotMatch(response.text,/official Lirunex information|Never share|@gencouvsupport|@limitessdtrader/i);
 assert.equal(response.needsAi,false);
 const security=supportBotResponse('Is this login link genuine?');
 assert.match(security.text,/I can’t verify that link or account/);
 assert.match(security.text,/https:\/\/lirunex\.com\/fraud-awareness\//);
});

test('copied-lot FAQ does not present an unconfirmed value as Lirunex information or disclose internal rules',()=>{
 const response=supportBotResponse('How do I set copied lot to 0.01?');
 assert.match(response.text,/does not specify a value for the copied-lot setting/);
 assert.doesNotMatch(response.text,/Gencouv instructions|Step 6|official Lirunex pages/i);
});

test('support question prompt is minimal while reminder opt-out preserves onboarding progress',()=>{
 const question=supportBotResponse('Ask a question');
 assert.equal(question.text,'What would you like to know?');
 assert.doesNotMatch(question.text,/official|password|one-time|identity document/i);
 const stop=supportBotResponse('/stop');
 assert.match(stop.text,/stop onboarding reminders/);
 assert.match(stop.text,/only affects reminders from this support bot/);
 const resume=supportBotResponse('/resume');
 assert.match(resume.text,/reminders are enabled again/);
 assert.match(supportBotFollowupText(4,'24h'),/Step 4 of 7: fund your account/);
 assert.match(supportBotFollowupText(4,'24h'),/tap “Next step”/i);
 assert.match(supportBotFollowupText(4,'72h'),/final onboarding check-in/);
 assert.match(supportBotFollowupText(4,'72h'),/\/stop/);
});

test('reviews remain directly accessible and generic support bot does not invoke Atlas responses',()=>{
 const reviews=supportBotResponse('Community reviews');
 assert.ok(reviews.text.includes('https://t.me/+JeGl_Wf2G-oyYTJk'));
 assert.equal(supportBotResponse('How are you?').needsAi,false);
});

test('support onboarding RPC returns rejected stale transitions as unaccepted',()=>{
 assert.match(actionAcceptanceMigration,/v_accepted boolean := false/);
 assert.match(actionAcceptanceMigration,/return query select p_chat_id, null::smallint, null::text, 0::bigint, false, false/);
 assert.equal((actionAcceptanceMigration.match(/v_accepted := true;/g) ?? []).length,7);
 assert.match(actionAcceptanceMigration,/v_state\.activity_version, v_state\.reminders_opted_out, v_accepted/);
 assert.doesNotMatch(actionAcceptanceMigration,/v_state\.activity_version, true/);
});
