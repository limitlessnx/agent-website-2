const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./helpers/load-typescript.cjs');

test('webhook rejects unauthenticated updates before any database or Telegram operation', async () => {
  const keys = ['GENCOUV_ATLAS_ENABLED','GENCOUV_ATLAS_WEBHOOK_SECRET','GENCOUV_ATLAS_BOT_TOKEN'];
  const previous = keys.map(key => process.env[key]);
  let calls = 0;
  try {
    Object.assign(process.env, {GENCOUV_ATLAS_ENABLED:'true', GENCOUV_ATLAS_WEBHOOK_SECRET:'synthetic-secret', GENCOUV_ATLAS_BOT_TOKEN:'synthetic-token'});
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
 const keys=['GENCOUV_ATLAS_ENABLED','GENCOUV_ATLAS_WEBHOOK_SECRET','GENCOUV_ATLAS_BOT_TOKEN','GENCOUV_ATLAS_AI_ENABLED'],previous=keys.map(key=>process.env[key]);let queued;
 try {
  Object.assign(process.env,{GENCOUV_ATLAS_ENABLED:'true',GENCOUV_ATLAS_WEBHOOK_SECRET:'synthetic-secret',GENCOUV_ATLAS_BOT_TOKEN:'synthetic-token',GENCOUV_ATLAS_AI_ENABLED:'true'});
  const conversation=await import('../lib/atlas/conversation.mjs');
  const route=load(path.resolve('app/api/gencouv/atlas/webhook/route.ts'),{
   '@/lib/supabase-server-rest':{supabaseRest:async(url,options)=>{if(url.startsWith('gencouv_atlas_subscribers?'))return [{stage:'new',interest:'nexus'}];if(url==='rpc/gencouv_atlas_enqueue'){queued=JSON.parse(options.body);return true;}throw Error(url);}},
   '@/lib/atlas/conversation.mjs':conversation,'@/lib/atlas/membership.mjs':{parseMembershipUpdate:()=>null},'@/lib/atlas/broadcast-input':{handleAtlasBroadcastUpdate:async()=>false},
   '@/lib/atlas/guide-validation.mjs':{guideSteps:[],validateAtlasGuide:()=>false},'@/lib/atlas/ai-routing':{classifyAtlasQuestion:async()=>({intents:['fees','risks'],opening:'direct'})},'@/lib/atlas/delivery':{deliverAtlas:async()=>{}},
  },'',{Request,Response});
  const message={update_id:100,message:{chat:{id:42,type:'private'},from:{id:42,first_name:'Test'},text:'What are the fees and risks?'}};
  assert.equal((await route.POST(new Request('https://example.test/api',{method:'POST',headers:{'x-telegram-bot-api-secret-token':'synthetic-secret'},body:JSON.stringify(message)}))).status,200);
  assert.match(queued.p_payload.text,/performance fees/);assert.match(queued.p_payload.text,/total capital loss/);
  assert.equal(queued.p_consent,null);assert.equal(queued.p_interest,null);assert.equal(queued.p_stage,null);assert.equal(queued.p_event,null);
 } finally {keys.forEach((key,index)=>{if(previous[index]===undefined)delete process.env[key];else process.env[key]=previous[index];});}
});

test('authenticated start captures campaign attribution and resumes saved onboarding',async()=>{
 const keys=['GENCOUV_ATLAS_ENABLED','GENCOUV_ATLAS_WEBHOOK_SECRET','GENCOUV_ATLAS_BOT_TOKEN'];
 const previous=keys.map(key=>process.env[key]);let queued,delivered=0;
 try {
  Object.assign(process.env,{GENCOUV_ATLAS_ENABLED:'true',GENCOUV_ATLAS_WEBHOOK_SECRET:'synthetic-secret',GENCOUV_ATLAS_BOT_TOKEN:'synthetic-token'});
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
  assert.match(queued.p_payload.text,/previously reported funding/);assert.equal(delivered,1);
 } finally {keys.forEach((key,index)=>{if(previous[index]===undefined)delete process.env[key];else process.env[key]=previous[index];});}
});
