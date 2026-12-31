import test from 'node:test';
import assert from 'node:assert/strict';
import {parseUpdate,reply,links,atlasWelcomeText} from '../lib/atlas/conversation.mjs';
const update = {update_id:1,message:{chat:{id:42,type:'private'},from:{id:42,first_name:'Newton'},text:'/start tiktok_a'}};
test('attribution and private identity',()=>{assert.equal(parseUpdate(update).source,'tiktok_a');assert.equal(parseUpdate({...update,message:{...update.message,chat:{id:42,type:'group'}}}),null);});
test('Telegram usernames are validated before persistence',()=>{
 assert.equal(parseUpdate({...update,message:{...update.message,from:{...update.message.from,username:'example_name'}}}).username,'example_name');
 assert.equal(parseUpdate({...update,message:{...update.message,from:{...update.message.from,username:'invalid name'}}}).username,null);
});
test('start automatically subscribes and exposes Join Community, DM Admin and Community reviews and performance',()=>{
 const response=reply('start');
 assert.equal(response.changes.consent,true);
 assert.equal(response.text,atlasWelcomeText);
 assert.match(response.text,/But don’t just take my word for it\.\n\n👇 Click the COMMUNITY REVIEWS button below to see what our actual subscribers are saying about their experience with Gencouv\./);
	 assert.equal(response.buttons.length,3);
	 assert.equal(response.buttons[0][0].url,links.community);
	 assert.equal(response.buttons[1][0].text,'DM Admin');
	 assert.equal(response.buttons[1][0].url,links.supportBot);
	 assert.equal(response.buttons[2][0].text,'Community reviews and performance');
	 assert.equal(response.buttons[2][0].url,links.reviews);
});
test('legacy reviews callback and results submenu open the review group',()=>{
 const reviews=reply('community_reviews');
 assert.equal(reviews.buttons[0][0].url,links.reviews);
 assert.equal(reply('menu:results').buttons[0][0].url,links.reviews);
});
test('frequency preferences remain reversible after automatic subscription',()=>{assert.equal(reply('pref_performance').changes.preference,'performance_only');assert.equal(reply('pref_performance').changes.consent,undefined);assert.equal(reply('pref_standard').changes.preference,'standard');});
test('main menu has the three welcome actions and each existing submenu has a back button',()=>{
	 const main=reply('menu:main');
	 assert.equal(main.buttons.length,3);
 for(const input of ['menu:systems','menu:results','menu:starter','menu:support']) {
   const submenu=reply(input);
   assert.ok(submenu.buttons.flat().some(button=>button.callback_data==='menu:main'));
 }
});
test('legacy menu callbacks remain routed to the new surfaces',()=>{
 assert.equal(reply('strategies').buttons.at(-1)[0].callback_data,'menu:main');
 assert.match(reply('/menu').text,/Explore the Gencouv Ecosystem/);
 assert.equal(reply('performance').buttons.at(-1)[0].callback_data,'menu:main');
});
test('explicit natural language stop requests are respected',()=>{assert.equal(reply('please stop sending me messages').changes.consent,false);assert.equal(reply('stop sales follow-ups').changes.preference,'performance_only');assert.equal(reply('how do i stop updates?').changes.consent,undefined);});
test('strategy descriptions retain risk without quoting unverified terms',()=>{assert.match(reply('nexus').text,/automated stops/);assert.match(reply('ironclad').text,/higher risk/);assert.match(reply('ironclad').text,/total capital loss/);assert.ok(reply('nexus').buttons.flat().every(button=>button.url!==links.performance&&button.url!==links.nexus&&button.url!==links.ironclad));});
test('onboarding uses the official broker portal without prescribing settings',()=>{assert.equal(reply('register').buttons[0][0].url,links.registration);assert.match(reply('connect').text,/official broker portal/);assert.ok(reply('connect').buttons.flat().every(button=>button.url!==links.nexus&&button.url!==links.ironclad));});
test('registration warns against sharing sensitive credentials and documents',()=>{assert.match(reply('register').text,/passwords, one-time codes or identity documents/);});
test('common questions get risk-aware answers without changing subscriber state',()=>{
 assert.match(reply('what are the fees?').text,/Gencouv strategy fees in writing/);
 assert.match(reply('can i withdraw profits?').text,/official broker portal/);
 assert.match(reply('is this guaranteed safe?').text,/cannot guarantee/);
 assert.match(reply('show performance').text,/Join the community reviews group to view subscriber feedback and performance screenshots/);
 for (const question of ['can i withdraw profits?', 'do not unsubscribe me', 'what are the fees?']) assert.deepEqual(reply(question).changes, {});
});
test('existing onboarding actions remain available without promoting reported statuses to verified',()=>{
 assert.equal(reply('onboarding').changes.stage,'onboarding_started');
 assert.equal(reply('start',{stage:'funded_reported'}).changes.consent,true);
 assert.equal(reply('connect').buttons.flat().some(button=>button.url===links.nexus||button.url===links.ironclad),false);
 assert.match(reply('connected').text,/not broker verified/);
});
test('human and secondary-service notifications require an explicit request',()=>{
 assert.equal(reply('question').needsAi,true);
 assert.equal(reply('support').changes.event,'human_requested');
 assert.equal(reply('request_mentorship').changes.event,'mentorship_requested');
 assert.equal(reply('request_bot').changes.event,'bot_requested');
 assert.equal(reply('what is mentorship?').changes.event,undefined);
});
