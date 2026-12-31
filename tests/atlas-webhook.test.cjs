const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/load-typescript.cjs');

test('webhook rejects unauthenticated updates before any database or Telegram operation', async () => {
  const keys = ['GENCOUV_ATLAS_ENABLED','GENCOUV_ATLAS_MODE','GENCOUV_ATLAS_WEBHOOK_SECRET','GENCOUV_ATLAS_BOT_TOKEN'];
  const previous = keys.map(key => process.env[key]);
  let calls = 0;
  try {
    Object.assign(process.env, {GENCOUV_ATLAS_ENABLED:'true',GENCOUV_ATLAS_MODE:'live', GENCOUV_ATLAS_WEBHOOK_SECRET:'synthetic-secret', GENCOUV_ATLAS_BOT_TOKEN:'synthetic-token'});
    const route = load(path.resolve('app/api/gencouv/atlas/webhook/route.ts'), {
      '@/lib/supabase-server-rest': {supabaseRest: async () => {calls++; return [];}},
      '@/lib/atlas/conversation.mjs': {parseUpdate: () => {calls++; return null;}, reply: () => {calls++;},isComplexQuestion:()=>false},
      '@/lib/atlas/delivery': {deliverAtlas: async () => {calls++;}},
      '@/lib/atlas/broadcast-input': {handleAtlasBroadcastUpdate: async () => false},
      '@/lib/atlas/membership.mjs': {parseMembershipUpdate: () => null},
      '@/lib/atlas/ai-routing': {classifyAtlasQuestion: async () => null},
      '@/lib/atlas/guide-validation.mjs': {guideSteps:[],validateAtlasGuide:()=>false},
    }, '', {Request, Response, fetch: async () => {calls++;}});
    const request = secret => new Request('https://example.test/api/gencouv/atlas/webhook', {method:'POST',headers: secret ? {'x-telegram-bot-api-secret-token':secret} : {},body:'{}'});
    assert.equal((await route.POST(request())).status, 401);
    assert.equal((await route.POST(request('wrong-secret'))).status, 401);
    assert.equal(calls, 0);
    process.env.GENCOUV_ATLAS_ENABLED = 'false';
    assert.equal((await route.POST(request('synthetic-secret'))).status, 503);
    assert.equal(calls, 0);
    process.env.GENCOUV_ATLAS_ENABLED = 'true';
    assert.equal((await route.POST(request('synthetic-secret'))).status, 200);
    assert.equal(calls, 1);
  } finally {
    keys.forEach((key, index) => {if (previous[index] === undefined) delete process.env[key]; else process.env[key] = previous[index];});
  }
});

test('AI-selected multi-part answers use approved text without changing subscriber state',async()=>{
 const keys=['GENCOUV_ATLAS_ENABLED','GENCOUV_ATLAS_MODE','GENCOUV_ATLAS_WEBHOOK_SECRET','GENCOUV_ATLAS_BOT_TOKEN','GENCOUV_ATLAS_AI_ENABLED'],previous=keys.map(key=>process.env[key]);let queued;
 try {
  Object.assign(process.env,{GENCOUV_ATLAS_ENABLED:'true',GENCOUV_ATLAS_MODE:'live',GENCOUV_ATLAS_WEBHOOK_SECRET:'synthetic-secret',GENCOUV_ATLAS_BOT_TOKEN:'synthetic-token',GENCOUV_ATLAS_AI_ENABLED:'true'});
  const conversation=await import('../lib/atlas/conversation.mjs');
  const route=load(path.resolve('app/api/gencouv/atlas/webhook/route.ts'),{
   '@/lib/supabase-server-rest':{supabaseRest:async(url,options)=>{if(url.startsWith('gencouv_atlas_subscribers?'))return [{stage:'new',interest:'nexus'}];if(url==='rpc/gencouv_atlas_enqueue'){queued=JSON.parse(options.body);return true;}throw Error(url);}},
   '@/lib/atlas/conversation.mjs':conversation,'@/lib/atlas/membership.mjs':{parseMembershipUpdate:()=>null},'@/lib/atlas/broadcast-input':{handleAtlasBroadcastUpdate:async()=>false},
   '@/lib/atlas/guide-validation.mjs':{guideSteps:[],validateAtlasGuide:()=>false},'@/lib/atlas/ai-routing':{classifyAtlasQuestion:async()=>({intents:['fees','risks'],opening:'direct'})},'@/lib/atlas/delivery':{deliverAtlas:async()=>{}},
  },'',{Request,Response});
  const message={update_id:100,message:{chat:{id:42,type:'private'},from:{id:42,first_name:'Test'},text:'What are the fees and risks?'}};
  assert.equal((await route.POST(new Request('https://example.test/api',{method:'POST',headers:{'x-telegram-bot-api-secret-token':'synthetic-secret'},body:JSON.stringify(message)}))).status,200);
  assert.match(queued.p_payload.text,/USD 2,000 and trading mentorship is USD 500/);assert.match(queued.p_payload.text,/total capital loss/);
  assert.equal(queued.p_consent,null);assert.equal(queued.p_interest,null);assert.equal(queued.p_stage,null);assert.equal(queued.p_event,null);
 } finally {keys.forEach((key,index)=>{if(previous[index]===undefined)delete process.env[key];else process.env[key]=previous[index];});}
});

test('authenticated start captures campaign attribution and resumes saved onboarding',async()=>{
 const keys=['GENCOUV_ATLAS_ENABLED','GENCOUV_ATLAS_MODE','GENCOUV_ATLAS_WEBHOOK_SECRET','GENCOUV_ATLAS_BOT_TOKEN'];
 const previous=keys.map(key=>process.env[key]);let queued,delivered=0;
 try {
  Object.assign(process.env,{GENCOUV_ATLAS_ENABLED:'true',GENCOUV_ATLAS_MODE:'live',GENCOUV_ATLAS_WEBHOOK_SECRET:'synthetic-secret',GENCOUV_ATLAS_BOT_TOKEN:'synthetic-token'});
  const conversation=await import('../lib/atlas/conversation.mjs');
  const route=load(path.resolve('app/api/gencouv/atlas/webhook/route.ts'),{
   '@/lib/supabase-server-rest':{supabaseRest:async(url,options)=>{if(url.startsWith('gencouv_atlas_subscribers?'))return [{stage:'funded_reported'}];if(url==='rpc/gencouv_atlas_enqueue'){queued=JSON.parse(options.body);return true;}throw Error(url);}},
   '@/lib/atlas/conversation.mjs':conversation,
   '@/lib/atlas/membership.mjs':{parseMembershipUpdate:()=>null},
   '@/lib/atlas/broadcast-input':{handleAtlasBroadcastUpdate:async()=>false},
   '@/lib/atlas/ai-routing':{classifyAtlasQuestion:async()=>null},
   '@/lib/atlas/guide-validation.mjs':{guideSteps:[],validateAtlasGuide:()=>false},
   '@/lib/atlas/delivery':{deliverAtlas:async()=>{delivered++;}},
  },'',{Request,Response,fetch:async()=>{throw Error('Unexpected network call');}});
  const message={update_id:99,message:{chat:{id:42,type:'private'},from:{id:42,first_name:'Test',username:'synthetic'},text:'/start tiktok_creative_a'}};
  const response=await route.POST(new Request('https://example.test/api',{method:'POST',headers:{'x-telegram-bot-api-secret-token':'synthetic-secret'},body:JSON.stringify(message)}));
  assert.equal(response.status,200);assert.equal(queued.p_source,'tiktok_creative_a');assert.equal(queued.p_username,'synthetic');
  assert.match(queued.p_payload.text,/Welcome to Gencouv/);assert.equal(queued.p_payload.photo,'https://fluxknight.space/assets/atlas-welcome.jpg');assert.ok(queued.p_payload.reply_markup.inline_keyboard.length>0);assert.equal(queued.p_consent,true);assert.equal(delivered,1);
 } finally {keys.forEach((key,index)=>{if(previous[index]===undefined)delete process.env[key];else process.env[key]=previous[index];});}
});

test('new menu callbacks remain routed through the existing outbox',async()=>{
 const keys=['GENCOUV_ATLAS_ENABLED','GENCOUV_ATLAS_MODE','GENCOUV_ATLAS_WEBHOOK_SECRET','GENCOUV_ATLAS_BOT_TOKEN'];
 const previous=keys.map(key=>process.env[key]);let queued;
 try {
  Object.assign(process.env,{GENCOUV_ATLAS_ENABLED:'true',GENCOUV_ATLAS_MODE:'live',GENCOUV_ATLAS_WEBHOOK_SECRET:'synthetic-secret',GENCOUV_ATLAS_BOT_TOKEN:'synthetic-token'});
  const conversation=await import('../lib/atlas/conversation.mjs');
  const route=load(path.resolve('app/api/gencouv/atlas/webhook/route.ts'),{
   '@/lib/supabase-server-rest':{supabaseRest:async(url,options)=>{if(url==='rpc/gencouv_atlas_enqueue'){queued=JSON.parse(options.body);return true;}throw Error(url);}},
   '@/lib/atlas/conversation.mjs':conversation,'@/lib/atlas/membership.mjs':{parseMembershipUpdate:()=>null},'@/lib/atlas/broadcast-input':{handleAtlasBroadcastUpdate:async()=>false},
   '@/lib/atlas/guide-validation.mjs':{guideSteps:[],validateAtlasGuide:()=>false},'@/lib/atlas/ai-routing':{classifyAtlasQuestion:async()=>null},'@/lib/atlas/delivery':{deliverAtlas:async()=>{}},
  },'',{Request,Response,AbortSignal,fetch:async()=>({ok:true,json:async()=>({ok:true})})});
  const callback={update_id:101,callback_query:{id:'callback-1',data:'menu:systems',from:{id:42,first_name:'Test'},message:{chat:{id:42,type:'private'},from:{id:999,is_bot:true},text:'welcome'}}};
  assert.equal((await route.POST(new Request('https://example.test/api',{method:'POST',headers:{'x-telegram-bot-api-secret-token':'synthetic-secret'},body:JSON.stringify(callback)}))).status,200);
  assert.equal(queued.p_action,'menu:systems');assert.match(queued.p_payload.text,/AI Systems & Compounding Tools/);
 } finally {keys.forEach((key,index)=>{if(previous[index]===undefined)delete process.env[key];else process.env[key]=previous[index];});}
});

test('explicit pilot mode is private, stateless, and cannot start the delivery worker', async()=>{
 const keys=['GENCOUV_ATLAS_ENABLED','GENCOUV_ATLAS_MODE','GENCOUV_ATLAS_PILOT_CHAT_IDS','GENCOUV_ATLAS_WEBHOOK_SECRET','GENCOUV_ATLAS_BOT_TOKEN','GENCOUV_ATLAS_WORKER_SECRET'];
 const previous=keys.map(key=>process.env[key]);
 const forbidden=()=>{assert.fail('Pilot attempted a live side effect');};
 try{
  Object.assign(process.env,{GENCOUV_ATLAS_ENABLED:'true',GENCOUV_ATLAS_MODE:'pilot',GENCOUV_ATLAS_PILOT_CHAT_IDS:'42, 77',GENCOUV_ATLAS_WEBHOOK_SECRET:'synthetic-secret',GENCOUV_ATLAS_BOT_TOKEN:'synthetic-token',GENCOUV_ATLAS_WORKER_SECRET:'synthetic-worker'});
  const route=load(path.resolve('app/api/gencouv/atlas/webhook/route.ts'),{
   '@/lib/supabase-server-rest':{supabaseRest:forbidden},'@/lib/atlas/conversation.mjs':await import('../lib/atlas/conversation.mjs'),
   '@/lib/atlas/membership.mjs':{parseMembershipUpdate:forbidden},'@/lib/atlas/broadcast-input':{handleAtlasBroadcastUpdate:forbidden},
   '@/lib/atlas/guide-validation.mjs':{guideSteps:[],validateAtlasGuide:forbidden},'@/lib/atlas/ai-routing':{classifyAtlasQuestion:forbidden},
   '@/lib/atlas/delivery':{deliverAtlas:forbidden},
  },'',{Request,Response,fetch:forbidden});
  const send=(id,type='private',secret='synthetic-secret')=>route.POST(new Request('https://example.test/api',{method:'POST',headers:{'x-telegram-bot-api-secret-token':secret},body:JSON.stringify({update_id:101,message:{chat:{id,type},from:{id},text:'/start'}})}));
  assert.equal((await send(42,'private','wrong')).status,401);
  assert.deepEqual(await (await send(90)).json(),{ignored:true});
  assert.deepEqual(await (await send(42,'group')).json(),{ignored:true});
  const result=await (await send(42)).json();
  assert.equal(result.method,'sendMessage');assert.equal(result.chat_id,42);assert.match(result.text,/no changes saved/);
  assert.ok(result.reply_markup.inline_keyboard.flat().length>0);
  assert.ok(result.reply_markup.inline_keyboard.flat().some(x=>x.url==='https://t.me/Tradewithgencouv'));
  assert.ok(result.reply_markup.inline_keyboard.flat().every(x=>x.callback_data || (x.url && /^https:\/\//.test(x.url))));
  process.env.GENCOUV_ATLAS_PILOT_CHAT_IDS='42,invalid';
  assert.deepEqual(await (await send(42)).json(),{ignored:true});
  const worker=load(path.resolve('app/api/cron/gencouv-atlas-delivery/route.ts'),{
   '@/lib/atlas/delivery':{deliverAtlas:forbidden},'@/lib/atlas/admin-delivery':{deliverAtlasAdminNotification:forbidden},
   '@/lib/atlas/followup-delivery':{deliverAtlasFollowup:forbidden},'@/lib/atlas/broadcast-delivery':{deliverAtlasReportPreview:forbidden,deliverAtlasBroadcast:forbidden,deliverAtlasBroadcastSummary:forbidden},
   '@/lib/atlas/alert-delivery':{deliverAtlasAlert:forbidden},'@/lib/supabase-server-rest':{supabaseRest:forbidden},
  },'',{Request,Response,fetch:forbidden});
  assert.equal((await worker.GET(new Request('https://example.test/cron',{headers:{authorization:'Bearer synthetic-worker'}}))).status,503);
  delete process.env.GENCOUV_ATLAS_MODE;
  assert.equal((await send(42)).status,503);
 } finally {keys.forEach((key,index)=>{if(previous[index]===undefined)delete process.env[key];else process.env[key]=previous[index];});}
});

test('private onboarding records only the allowlisted tester and never invokes automation', async(t)=>{
 const env={GENCOUV_ATLAS_ENABLED:'true',GENCOUV_ATLAS_MODE:'onboarding',GENCOUV_ATLAS_PILOT_CHAT_IDS:'42',GENCOUV_ATLAS_BOT_TOKEN:'synthetic-token',GENCOUV_ATLAS_WEBHOOK_SECRET:'synthetic-secret',GENCOUV_ATLAS_AI_ENABLED:'true',GENCOUV_ATLAS_COMMUNITY_CHAT_ID:'-20'};
 const prior=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
 t.after(()=>{for(const [k,v] of Object.entries(prior)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
 const denied=()=>assert.fail('Unexpected live path');const writes=[], deliveries=[];
 const route=load(path.resolve('app/api/gencouv/atlas/webhook/route.ts'),{
   '@/lib/supabase-server-rest':{supabaseRest:async(url,args)=>{assert.equal(url,'rpc/gencouv_atlas_enqueue');writes.push(JSON.parse(args.body));}},
   '@/lib/atlas/conversation.mjs':await import('../lib/atlas/conversation.mjs'),
   '@/lib/atlas/membership.mjs':{parseMembershipUpdate:denied},
   '@/lib/atlas/broadcast-input':{handleAtlasBroadcastUpdate:denied},
   '@/lib/atlas/guide-validation.mjs':{guideSteps:[],validateAtlasGuide:denied},'@/lib/atlas/ai-routing':{classifyAtlasQuestion:denied},
   '@/lib/atlas/delivery':{deliverAtlas:async(_token,id,chat)=>deliveries.push([id,chat])},
 },'',{Request,Response,fetch:denied});
 const req=(id,chat,text)=>route.POST(new Request('https://synthetic.test/api',{method:'POST',headers:{'x-telegram-bot-api-secret-token':'synthetic-secret'},body:JSON.stringify({update_id:id,message:{chat:{id:chat,type:'private'},from:{id:chat},text}})}));
 assert.deepEqual(await (await req(1,17,'/start')).json(),{ignored:true});
 assert.deepEqual(await (await req(2,42,'/connect')).json(),{ignored:true});
 for(const [id,text] of [[3,'/start'],[4,'/onboarding'],[5,'/fees'],[6,'/subscribe'],[7,'/stop']]){
   assert.deepEqual(await (await req(id,42,text)).json(),{success:true});
 }
 assert.deepEqual(writes.map(x=>[x.p_chat_id,x.p_stage,x.p_consent,x.p_event]),[[42,null,null,null],[42,'onboarding_started',null,null],[42,null,null,null],[42,null,true,null],[42,null,false,null]]);
 assert.deepEqual(deliveries,[[3,42],[4,42],[5,42],[6,42],[7,42]]);
 assert.match(writes[2].p_payload.text,/USD 2,000/);assert.equal(writes[2].p_payload.reply_markup,undefined);
});
