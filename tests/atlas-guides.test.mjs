import test from 'node:test';
import assert from 'node:assert/strict';
import {validateAtlasGuide} from '../lib/atlas/guide-validation.mjs';

test('editable guides accept official links and reject unsafe instructions',()=>{
 assert.equal(validateAtlasGuide('account','Open the account section.','https://lirunex.com/client-portal-guide-verify-deposit-trade/'),true);
 for(const text of ['Send your password','Enter your OTP','Guaranteed return','Send funds to me','Deposit 100 now','Visit https://example.test']) assert.equal(validateAtlasGuide('account',text,''),false);
 assert.equal(validateAtlasGuide('account','Open the account section.','https://lirunex.com.attacker.test/image'),false);
 assert.equal(validateAtlasGuide('account','Open the account section.','http://lirunex.com/image'),false);
 assert.equal(validateAtlasGuide('unknown','Text',''),false);
});
