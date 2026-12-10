/* eslint-disable @typescript-eslint/no-require-imports */
const test=require('node:test'),assert=require('node:assert/strict'),load=require('./helpers/load-typescript.cjs');
const requestId='40000000-0000-4000-8000-000000000001';
function runtimeFixture({providerError=false,noKey=false}={}){
 const reads=[],requests=[],holds=[];
 const result=table=>table==='client_onboarding_profiles'?{business_name:'Synthetic Wellness',industry:'beauty-salons',business_description:'A synthetic beauty business',business_knowledge:{services:'Synthetic treatment',pricing:'NGN 10,000'}}:table==='ai_model_catalog'?{id:'approved-model',provider:'openai',model_key:'gpt-5.6-luna',capabilities:{cost_profile:'high_volume'}}:[];
 const admin={from:table=>{
  const chain={select:()=>chain,eq:(key,value)=>{reads.push({table,key,value});return chain;},in:()=>chain,order:()=>chain,limit:()=>chain,maybeSingle:async()=>({data:result(table),error:null}),then:(resolve,reject)=>Promise.resolve({data:result(table),error:null}).then(resolve,reject)};return chain;
 }};
 const mocks={
  '@/lib/runtime/operation-metering':load('lib/runtime/operation-metering.ts'),
  '@/lib/flux-ai-operation':{withFluxAiOperation:async(input,run,describe)=>{holds.push(input);const result=await run();const completion=describe(result);assert.equal(completion.reference,'model-receipt');assert.equal(completion.accepted,true);assert.ok(completion.cache);return result;}},
  '@/lib/supabase/admin':{createAdminClient:()=>admin},
  '@/lib/flux-ai-metering-core':{preflightChargeableFluxAi:async input=>assert.equal(input.organizationId,'own-org')},
 };
 for(const name of ['maia-estate-tools','maia-estate-context','maia-property-tools','maia-hotel-tools','maia-appointment-tools'])mocks['@/lib/ai/'+name]={};
 for(const name of ['real-estate-access','real-estate-inspections','canonical-customer','hotel-communication-policy','limitless-inspections','human-operations'])mocks['@/lib/'+name]={};
 mocks['@/lib/ai/limitless-handoff-policy.mjs']={};
 const runtime=load('lib/ai/maia-runtime.ts',mocks,'',{process:{env:noKey?{}:{OPENAI_API_KEY:'synthetic-test-key'}},fetch:async(url,options)=>{
  const body=JSON.parse(options.body);requests.push({url,body});return {ok:!providerError,status:providerError?503:200,json:async()=>providerError?{error:{message:'Synthetic outage'}}:{id:'model-receipt',output:[{type:'message',content:[{type:'output_text',text:'Our synthetic treatment is NGN 10,000.'}]}],usage:{input_tokens:10,output_tokens:12,total_tokens:22}}};
 }});
 return {runtime,reads,requests,holds};
}
test('private preview uses only its own saved business facts, approved model and no action tools',async()=>{
 const f=runtimeFixture();const result=await f.runtime.previewMaiaOnboarding({organizationId:'own-org',message:'Book an appointment and contact a customer',requestId});
 assert.equal(result.mode,'private_business_preview');assert.match(result.reply,/NGN 10,000/);assert.equal(f.requests.length,1);assert.equal(f.requests[0].body.tools,undefined);assert.equal(f.requests[0].body.tool_choice,undefined);assert.equal(f.requests[0].body.max_output_tokens,600);assert.match(JSON.stringify(f.requests[0].body.input),/No action tools/);assert.match(JSON.stringify(f.requests[0].body.input),/Synthetic treatment/);assert.equal(f.holds[0].organizationId,'own-org');assert.equal(f.holds[0].operationId,requestId);
 for(const table of ['client_onboarding_profiles','organization_ai_model_assignments'])assert.ok(f.reads.some(row=>row.table===table&&row.key==='organization_id'&&row.value==='own-org'));
 assert.ok(!f.reads.some(row=>/customers|appointments|communications/.test(row.table)));
});
test('missing model credentials and provider failures never produce a passed preview',async()=>{
 const missing=runtimeFixture({noKey:true});await assert.rejects(missing.runtime.previewMaiaOnboarding({organizationId:'own-org',message:'Hello',requestId}),/not configured/);assert.equal(missing.requests.length,0);
 const failed=runtimeFixture({providerError:true});await assert.rejects(failed.runtime.previewMaiaOnboarding({organizationId:'own-org',message:'Hello',requestId}),/OpenAI request failed/);assert.equal(failed.requests.length,1);
});
function routeFixture({session={userId:'owner',organizationId:'own-org',role:'owner'},owner=true}={}){
 const calls=[];const route=load('app/api/portal/onboarding-preview/route.ts',{
  'next/server':{NextResponse:{json:(body,{status=200}={})=>({body,status})}},
  '@/lib/client-auth':{getClientSession:async()=>session},
  '@/lib/organization-membership':{getOrganizationAccessContext:async()=>({}),assertOrganizationOwner:()=>{if(!owner)throw Error('owner only');}},
  '@/lib/ai/maia-runtime':{previewMaiaOnboarding:async input=>{calls.push(input);return {mode:'private_business_preview',reply:'Synthetic reply'};}},
  '@/lib/onboarding-analytics':{recordOnboardingMilestone:async()=>undefined},
 },'',{URL,console:{error:()=>undefined}});
 return {calls,post:(body,origin='https://fluxknight.space')=>route.POST({url:'https://fluxknight.space/api/portal/onboarding-preview',headers:new Headers({origin}),json:async()=>body})};
}
test('preview API rejects anonymous, read-only preview, managers, cross-origin and malformed requests',async()=>{
 for(const [options,status] of [[{session:null},401],[{session:{isAdminPreview:true}},401],[{owner:false},403]]){const f=routeFixture(options);assert.equal((await f.post({message:'Hello',request_id:requestId})).status,status);assert.equal(f.calls.length,0);}
 const f=routeFixture();assert.equal((await f.post({message:'Hello',request_id:requestId},'https://attacker.example')).status,403);assert.equal((await f.post({message:'x',request_id:requestId})).status,400);assert.equal(f.calls.length,0);
});
test('preview API ignores forged organization and actor fields',async()=>{
 const f=routeFixture();const response=await f.post({message:'What do you offer?',request_id:requestId,organization_id:'foreign',user_id:'foreign'});assert.equal(response.status,200);assert.equal(f.calls[0].organizationId,'own-org');assert.equal(f.calls[0].requestId,requestId);
});
