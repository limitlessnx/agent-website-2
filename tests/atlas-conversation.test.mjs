import test from 'node:test';
import assert from 'node:assert/strict';
import {parseUpdate,reply,links} from '../lib/atlas/conversation.mjs';
const update = {update_id:1,message:{chat:{id:42,type:'private'},from:{id:42,first_name:'Newton'},text:'/start tiktok_a'}};
test('attribution and private identity',()=>{assert.equal(parseUpdate(update).source,'tiktok_a');assert.equal(parseUpdate({...update,message:{...update.message,chat:{id:42,type:'group'}}}),null);});
test('consent is explicit and reversible',()=>{assert.equal(reply('start').changes.consent,undefined);assert.equal(reply('subscribe').changes.consent,true);assert.equal(reply('/stop').changes.consent,false);});
test('strategy terms and risk',()=>{assert.match(reply('nexus').text,/\$20/);assert.match(reply('ironclad').text,/35%/);assert.match(reply('ironclad').text,/total capital loss/);assert.equal(reply('nexus').buttons[0][0].url,links.performance);});
test('onboarding uses official referral and minimum lot warning',()=>{assert.equal(reply('register').buttons[0][0].url,links.registration);assert.match(reply('connect').text,/proportional risk/);});
