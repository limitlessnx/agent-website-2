const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/load-typescript.cjs');

test('admin delivery requires a numeric destination and labels customer reports', async () => {
  let claims=0, payload, result;
  const api=load(path.resolve('lib/atlas/admin-delivery.ts'), {
    '@/lib/supabase-server-rest': {supabaseRest: async (url, options) => {
      if (url.startsWith('rpc/')) {claims++; return [{update_id:7,chat_id:42,event_kind:'connected_reported',attempts:1}];}
      result=JSON.parse(options.body); return [];
    }},
  },'',{AbortSignal,fetch:async (_url, options)=>{payload=JSON.parse(options.body);return {ok:true,json:async()=>({ok:true})};}});
  assert.equal(await api.deliverAtlasAdminNotification('synthetic','@name'),false);
  assert.equal(claims,0);
  assert.equal(await api.deliverAtlasAdminNotification('synthetic','123456'),true);
  assert.equal(payload.chat_id,'123456');
  assert.match(payload.text,/reported connecting/);
  assert.match(payload.text,/not independently verified/);
  assert.equal(result.state,'sent');
});
