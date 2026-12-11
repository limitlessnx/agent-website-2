const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/load-typescript.cjs');

const key = 'a'.repeat(64);
const target = 'https://fluxknight.space/api/gencouv/atlas-transport-pilot';
const defaults = {
 VERCEL_ENV:'production', GENCOUV_ATLAS_TRANSPORT_PILOT:'true',
 GENCOUV_ATLAS_PILOT_CHAT_IDS:'42', GENCOUV_ATLAS_PILOT_SETUP_KEY:key,
 GENCOUV_ATLAS_WEBHOOK_SECRET:'b'.repeat(32), GENCOUV_ATLAS_BOT_TOKEN:'1:synthetic-token',
};
function fixture(t, overrides={}, bot='GencouvAtlasBot', before={url:'',pending_update_count:0}) {
 const saved = Object.fromEntries(Object.keys(defaults).map(k=>[k,process.env[k]]));
 Object.assign(process.env,defaults,overrides);
 t.after(()=>{for(const [k,v] of Object.entries(saved)) if(v===undefined) delete process.env[k]; else process.env[k]=v;});
 const calls=[];
 const fetch = async (url, init) => {
   assert.equal(new URL(url).host,'api.telegram.org');
   assert.equal(init.redirect,'error');
   const method=url.split('/').at(-1);
   const args=JSON.parse(init.body);
   calls.push({method,args});
   let result;
   if(method==='getMe') result={is_bot:true,username:bot};
   else if(method==='getWebhookInfo') result=calls.some(c=>c.method==='setWebhook')?{url:target,allowed_updates:calls.find(c=>c.method==='setWebhook').args.allowed_updates}:before;
   else if(method==='setWebhook') result=true;
   else assert.fail('Unexpected Telegram method');
   return Response.json({ok:true,result});
 };
 const route=load(path.resolve('app/api/gencouv/atlas-transport-pilot/route.ts'),{'../atlas/webhook/route':{POST:async()=>Response.json({delegated:true})}},'',{Request,Response,fetch,URL,AbortSignal});
 return {calls,update:(payload,secret='b'.repeat(32))=>route.POST(new Request('https://example.test/pilot',{method:'POST',headers:{'x-telegram-bot-api-secret-token':secret},body:JSON.stringify(payload)})),run:(action,bearer=key)=>route.POST(new Request('https://example.test/pilot-setup?action='+action,{method:'POST',headers:{authorization:'Bearer '+bearer}}))};
}
test('pilot setup rejects wrong credentials before Telegram operations',async(t)=>{
 const f=fixture(t); assert.equal((await f.run('connect','c'.repeat(64))).status,401); assert.deepEqual(f.calls,[]);
});
test('pilot setup is inert outside production pilot',async(t)=>{
 const f=fixture(t,{VERCEL_ENV:'preview'});assert.equal((await f.run('connect')).status,404);assert.deepEqual(f.calls,[]);
});
test('pilot status verifies bot identity without registering',async(t)=>{
 const f=fixture(t);assert.deepEqual(await (await f.run('status')).json(),{state:'not_registered'});
 assert.deepEqual(f.calls.map(c=>c.method),['getMe','getWebhookInfo']);
});
test('pilot setup preserves a different existing registration',async(t)=>{
 const f=fixture(t,{},'GencouvAtlasBot',{url:'https://another.example/webhook',pending_update_count:0});
 assert.deepEqual(await (await f.run('connect')).json(),{state:'different_webhook_preserved'});
 assert.deepEqual(f.calls.map(c=>c.method),['getMe','getWebhookInfo']);
});
test('pilot setup preserves queued updates and does not change registration',async(t)=>{
 const f=fixture(t,{},'GencouvAtlasBot',{url:'',pending_update_count:3});
 assert.deepEqual(await (await f.run('connect')).json(),{state:'pending_updates_preserved'});
 assert.deepEqual(f.calls.map(c=>c.method),['getMe','getWebhookInfo']);
});
test('pilot setup refuses a different bot identity',async(t)=>{
 const f=fixture(t,{},'UnexpectedBot');assert.deepEqual(await (await f.run('connect')).json(),{state:'unexpected_bot'});
 assert.deepEqual(f.calls.map(c=>c.method),['getMe']);
});
test('pilot setup only installs the fixed webhook and checks what Telegram stored',async(t)=>{
 const f=fixture(t);assert.deepEqual(await (await f.run('connect')).json(),{state:'registered'});
 assert.deepEqual(f.calls.map(c=>c.method),['getMe','getWebhookInfo','setWebhook','getWebhookInfo']);
 assert.deepEqual(f.calls[2].args,{url:target,secret_token:'b'.repeat(32),allowed_updates:['message','callback_query'],drop_pending_updates:false});
});

test('only the authorized private sender can receive the pilot start response',async(t)=>{
 const f=fixture(t);
 const message=(chatId,senderId,type='private',text='/start')=>({update_id:1,message:{chat:{id:chatId,type},from:{id:senderId,is_bot:false},text}});
 assert.equal((await f.update(message(42,42),'wrong')).status,401);
 for(const m of [message(42,43),message(43,43),message(42,42,'group'),message(42,42,'private','/other')])
   assert.deepEqual(await (await f.update(m)).json(),{state:'ignored'});
 const allowed=await (await f.update(message(42,42))).json();
 assert.equal(allowed.chat_id,42);assert.equal(allowed.method,'sendMessage');assert.match(allowed.text,/No subscriber data was saved/);
 assert.deepEqual(f.calls,[]);
});
test('removing the temporary setup key leaves only the private start response active',async(t)=>{
 const f=fixture(t,{GENCOUV_ATLAS_PILOT_SETUP_KEY:''});
 assert.equal((await f.run('connect')).status,404);
 assert.deepEqual(f.calls,[]);
});

test('live mode can upgrade the verified webhook to receive callbacks without dropping anything',async(t)=>{
 const f=fixture(t,{GENCOUV_ATLAS_MODE:'live',GENCOUV_ATLAS_ENABLED:'true'},'GencouvAtlasBot',{url:target,pending_update_count:0,allowed_updates:['message']});
 assert.deepEqual(await (await f.run('upgrade')).json(),{state:'registered'});
 assert.equal(f.calls[2].args.url,target);assert.equal(f.calls[2].args.drop_pending_updates,false);
 assert.deepEqual(f.calls[2].args.allowed_updates,['message','callback_query']);
 assert.deepEqual(await (await f.update({})).json(),{delegated:true});
});

test('live start self-heals a legacy message-only webhook before delegation',async(t)=>{
 const f=fixture(t,{GENCOUV_ATLAS_MODE:'live',GENCOUV_ATLAS_ENABLED:'true'},'GencouvAtlasBot',{url:target,pending_update_count:0,allowed_updates:['message']});
 const update={update_id:2,message:{chat:{id:42,type:'private'},from:{id:42,is_bot:false},text:'/start'}};
 assert.deepEqual(await (await f.update(update)).json(),{delegated:true});
 assert.equal(f.calls[0].method,'getWebhookInfo');
 assert.deepEqual(f.calls[1].args,{url:target,secret_token:'b'.repeat(32),allowed_updates:['message','callback_query'],drop_pending_updates:false});
});
