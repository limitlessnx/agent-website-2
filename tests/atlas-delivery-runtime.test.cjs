const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/load-typescript.cjs');

for (const scenario of ['accepted', 'rate-limited', 'blocked', 'timeout']) {
  test('delivery records ' + scenario + ' without unsafe retries', async () => {
    const writes = [];let blocked=0;
    const api = load(path.resolve('lib/atlas/delivery.ts'), {
      '@/lib/supabase-server-rest': {supabaseRest: async (url, options) => {
        if (url === 'rpc/gencouv_atlas_claim') return [{update_id:123,chat_id:42,lease_at:'2026-12-10T00:00:00Z',payload:{chat_id:42,text:'synthetic'},attempts:1}];
        if (url === 'rpc/gencouv_atlas_mark_blocked') {blocked++;return null;}
        writes.push({url, data: JSON.parse(options.body)});
        return [];
      }},
    }, '', {AbortSignal, fetch: async () => {
      if (scenario === 'timeout') throw new Error('synthetic timeout');
      if (scenario === 'rate-limited') return {ok:false, json:async()=>({ok:false,error_code:429,parameters:{retry_after:120}})};
      if (scenario === 'blocked') return {ok:false, json:async()=>({ok:false,error_code:403})};
      return {ok:true, json:async()=>({ok:true})};
    }});
    assert.equal(await api.deliverAtlas('synthetic-token', 123), true);
    assert.equal(writes.length, 1);
    assert.equal(blocked,scenario==='blocked'?1:0);
    assert.match(writes[0].url, /state=eq.sending/);
    assert.equal(writes[0].data.state, {accepted:'sent','rate-limited':'pending',blocked:'failed',timeout:'uncertain'}[scenario]);
    if (scenario === 'rate-limited') assert.ok(Date.parse(writes[0].data.next_attempt_at) - Date.now() > 110000);
  });
}

test('controlled delivery never sends a payload for a different Telegram chat',async()=>{
 const api=load(path.resolve('lib/atlas/delivery.ts'),{
  '@/lib/supabase-server-rest':{supabaseRest:async()=>[{update_id:1,chat_id:42,payload:{chat_id:43}}]},
 },'',{fetch:async()=>assert.fail('must not send'),AbortSignal});
 assert.equal(await api.deliverAtlas('synthetic-token',1,42),false);
});

test('welcome photo rejection falls back to the text and buttons',async()=>{
 const calls=[],writes=[];
 const api=load(path.resolve('lib/atlas/delivery.ts'),{
  '@/lib/supabase-server-rest':{supabaseRest:async(url,options)=>{
   if(url==='rpc/gencouv_atlas_claim')return [{update_id:124,chat_id:42,lease_at:'2026-12-10T00:00:00Z',payload:{chat_id:42,photo:'https://example.test/welcome.jpg',text:'welcome',reply_markup:{inline_keyboard:[]}},attempts:1}];
   writes.push({url,data:JSON.parse(options.body)});return [];
  }},
 },'',{AbortSignal,fetch:async(url,options)=>{
  const method=String(url).split('/').pop();calls.push({method,payload:JSON.parse(options.body)});
  return method==='sendPhoto'?{ok:false,json:async()=>({ok:false,error_code:400})}:{ok:true,json:async()=>({ok:true})};
 }});
 assert.equal(await api.deliverAtlas('synthetic-token',124),true);
 assert.deepEqual(calls.map(call=>call.method),['sendPhoto','sendMessage']);
 assert.equal(calls[1].payload.text,'welcome');assert.deepEqual(calls[1].payload.reply_markup,{inline_keyboard:[]});
 assert.equal(writes[0].data.state,'sent');
});
