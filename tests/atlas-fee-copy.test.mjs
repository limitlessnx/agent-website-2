import test from 'node:test';
import assert from 'node:assert/strict';
import { reply } from '../lib/atlas/conversation.mjs';

test('Atlas quotes only confirmed Gencouv prices and refers strategy fees to written terms', () => {
  assert.match(reply('fees').text, /USD 2,000 and trading mentorship is USD 500/);
  assert.match(reply('fees').text, /Gencouv strategy fees in writing/);
  assert.match(reply('bot').text, /\$2,000/);
  assert.match(reply('mentorship').text, /\$500/);
  for (const action of ['strategies','nexus','ironclad','withdrawals','account','connect']) {
    assert.doesNotMatch(reply(action).text, /\$|%|0\.01|high.water mark|performance fee/i);
  }
  assert.match(reply('register').text, /referral commissions/);
});
