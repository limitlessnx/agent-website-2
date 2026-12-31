const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const load=require('./helpers/load-typescript.cjs');

const endpoint=path.resolve('app/api/cron/gencouv-support-bot-followups/route.ts');
const workerSecret='support-worker-secret-'.padEnd(40,'x');
const botToken='123456:synthetic-token';

async function withEnv(values,run){
 const previous={};
 for(const [key,value] of Object.entries(values)){
  previous[key]=process.env[key];
  if(value===undefined)delete process.env[key];else process.env[key]=value;
 }
 try{return await run();}finally{
  for(const [key,value] of Object.entries(previous)){
   if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
 }
}

function makeWorker(supabaseRest,telegramFetch){
 return load(endpoint,{
  '@/lib/supabase-server-rest':{supabaseRest},
  '@/lib/atlas/support-bot.mjs':{
   supportBotFollowupText:(step,kind)=>`Reminder ${kind}: Step ${step}`,
   onboardingResumeMarkup:step=>({inline_keyboard:[[{text:`Resume Step ${step}`,callback_data:`support:onboarding:resume:${step}`}]]}),
  },
 },'',{AbortSignal,fetch:telegramFetch,Response});
}

function request(token=workerSecret){
 return new Request('https://example.test/api/cron/gencouv-support-bot-followups',{headers:{authorization:`Bearer ${token}`}});
}

function dueFollowup(){return{id:17,chat_id:42,kind:'24h',attempts:1,lease_at:'2026-12-31T15:30:00.000Z'};}

function rpcResults(row=dueFollowup(),authorization={authorized:true,chat_id:42,current_step:4,kind:'24h'}){
 return async(url)=>{
  if(url==='rpc/gencouv_support_bot_claim_followup')return row?[row]:[];
  if(url==='rpc/gencouv_support_bot_authorize_followup')return authorization?[authorization]:[];
  return [];
 };
}

function enabledEnv(){return{
 GENCOUV_ATLAS_WORKER_SECRET:workerSecret,
 GENCOUV_SUPPORT_BOT_TOKEN:botToken,
 GENCOUV_SUPPORT_BOT_ENABLED:'true',
};}

test('support-bot follow-up worker rejects invalid authorization before database or Telegram calls',async()=>{
 let calls=0;
 const worker=makeWorker(async()=>{calls++;throw new Error('must not access database');},async()=>{calls++;throw new Error('must not call Telegram');});
 await withEnv(enabledEnv(),async()=>{
  const response=await worker.GET(request('Bearer wrong'));
  assert.equal(response.status,401);
  assert.deepEqual(await response.json(),{error:'Unauthorized'});
 });
 assert.equal(calls,0);
});

test('support-bot follow-up worker sends the authorized user a reminder for their current step',async()=>{
 const restCalls=[];
 let telegramRequest;
 const worker=makeWorker(async(url,options={})=>{
  restCalls.push({url,options});
  return rpcResults()(url);
 },async(url,options)=>{
  telegramRequest={url,body:JSON.parse(options.body)};
  return new Response(JSON.stringify({ok:true}),{status:200});
 });
 await withEnv(enabledEnv(),async()=>{
  const response=await worker.GET(request());
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{enabled:true,processed:1});
 });
 assert.equal(telegramRequest.url,`https://api.telegram.org/bot${botToken}/sendMessage`);
 assert.deepEqual(telegramRequest.body,{
  chat_id:42,
  text:'Reminder 24h: Step 4',
  reply_markup:{inline_keyboard:[[{text:'Resume Step 4',callback_data:'support:onboarding:resume:4'}]]},
  link_preview_options:{is_disabled:true},
 });
 const sent=restCalls.find(call=>call.url==='gencouv_support_bot_followups?id=eq.17&state=eq.sending');
 assert.ok(sent,'claimed reminder should be finalized');
 assert.equal(JSON.parse(sent.options.body).state,'sent');
});

test('support-bot follow-up worker does not send when there is no due follow-up',async()=>{
 let telegramCalls=0;
 const worker=makeWorker(async(url,options={})=>rpcResults(null)(url),async()=>{telegramCalls++;return new Response('{}',{status:200});});
 await withEnv(enabledEnv(),async()=>{
  const response=await worker.GET(request());
  assert.deepEqual(await response.json(),{enabled:true,processed:0});
 });
 assert.equal(telegramCalls,0);
});

test('support-bot follow-up worker permanently stops reminders when Telegram reports a blocked bot',async()=>{
 const restCalls=[];
 const worker=makeWorker(async(url,options={})=>{
  restCalls.push({url,options});
  return rpcResults()(url);
 },async()=>new Response(JSON.stringify({ok:false,error_code:403}),{status:403}));
 await withEnv(enabledEnv(),async()=>{
  const response=await worker.GET(request());
  assert.deepEqual(await response.json(),{enabled:true,processed:1});
 });
 const blocked=restCalls.find(call=>call.url==='gencouv_support_bot_onboarding?chat_id=eq.42');
 assert.ok(blocked,'blocked Telegram chat must be recorded');
 assert.ok(JSON.parse(blocked.options.body).telegram_blocked_at);
 const finalized=restCalls.find(call=>call.url==='gencouv_support_bot_followups?id=eq.17&state=eq.sending');
 assert.equal(JSON.parse(finalized.options.body).state,'failed');
});

test('support-bot follow-up worker reschedules Telegram rate limits with the provider retry delay',async()=>{
 const restCalls=[];
 const started=Date.now();
 const worker=makeWorker(async(url,options={})=>{
  restCalls.push({url,options});
  return rpcResults()(url);
 },async()=>new Response(JSON.stringify({ok:false,error_code:429,parameters:{retry_after:90}}),{status:429}));
 await withEnv(enabledEnv(),async()=>{
  const response=await worker.GET(request());
  assert.deepEqual(await response.json(),{enabled:true,processed:1});
 });
 const finalized=restCalls.find(call=>call.url==='gencouv_support_bot_followups?id=eq.17&state=eq.sending');
 const update=JSON.parse(finalized.options.body);
 assert.equal(update.state,'pending');
 assert.ok(Date.parse(update.next_attempt_at)>=started+89_000);
 assert.equal(update.lease_at,null);
});
