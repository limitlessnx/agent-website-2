const test=require("node:test");
const assert=require("node:assert/strict");
const load=require("./helpers/load-typescript.cjs");
const trace=load("lib/runtime/operation-metering.ts");
const org="10000000-0000-4000-8000-000000000001", foreign="10000000-0000-4000-8000-000000000002";
const event="10000000-0000-4000-8000-000000000003", execution="10000000-0000-4000-8000-000000000004";
const payload={organizationId:org,agentId:"agent",sourceSystemId:"source",channel:"whatsapp",customerPhone:"+15550000000",
  provider:"meta_whatsapp",externalEventId:"provider-inbound",message:"Synthetic inquiry"};
const base={organizationId:org,executionAnchor:event,step:"provider",lane:"provider_adapter",kind:"third_party",channel:"internal",unit:"request",credit:{mode:"unlinked"}};

test("a scoped operation keeps a stable correlation key; sibling operations and tenants never collide",()=>{
 const first=trace.operationMeteringMetadata({...base,customerPhone:payload.customerPhone,message:payload.message});
 assert.equal(first.metering_credit_link,"unlinked");
 assert.equal(first.metering_kind,"third_party");
 assert.equal(first.metering_operation_key,trace.operationMeteringMetadata(base).metering_operation_key);
 assert.notEqual(first.metering_operation_key,trace.operationMeteringMetadata({...base,organizationId:foreign}).metering_operation_key);
 assert.notEqual(first.metering_operation_key,trace.operationMeteringMetadata({...base,kind:"workflow_execution"}).metering_operation_key);
 assert.doesNotMatch(JSON.stringify(first),/15550000000|Synthetic inquiry|provider-inbound/);
 assert.equal(Object.keys(trace.operationMeteringMetadata({...base,executionAnchor:"+15550000000"})).length,0);
 assert.equal(Object.keys(trace.operationMeteringMetadata({...base,organizationId:null})).length,0);
});

function common(capture){
 const logger={info(){},warn(){},error(){}};
 return {"@trigger.dev/sdk":{task:definition=>definition,logger,AbortTaskRunError:Error},
   "@/lib/runtime/operation-metering":trace,
   "@/lib/real-estate-customer-service-window":{recordRealEstateCustomerInboundWindow:async()=>true},
   "@/lib/canonical-customer":{resolveCanonicalCustomer:async()=>({customerId:"customer"}),getOrCreateCanonicalConversation:async()=>"conversation",
     addCanonicalCrmMessage:async message=>capture.messages.push(message)},
 };
}

test("dedicated Maia links the saved inbound anchor to a persisted reply, without metering it twice on replay",async()=>{
 const capture={messages:[],ops:[],sends:0};let complete=false;
 const mocks={...common(capture),
  "@/lib/ai/maia-runtime":{isMaiaSimpleGreeting:()=>false,runMaia:async input=>{capture.ops.push(input);
    return {sessionId:"session",reply:"Synthetic reply",steps:1,toolResults:[]};}},
  "@/lib/ai/optional-real-estate-operation":{},
  "@/lib/supabase/admin":{createAdminClient:()=>({from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:{status:"open"}})})})},
  "@/lib/tenant-contact-dates":{captureTenantContactDates:async()=>{}},
  "@/lib/maia-outbound":{dispatchMaiaOutboundMessage:async()=>{capture.sends++;return {providerMessageId:"receipt"};}},
  "@/lib/whatsapp-delivery":{sendMaiaWhatsAppTypingIndicator:async()=>false},
  "@/lib/ai/limitless-realty-maia":{},
  "@/lib/limitless-followup-contract":{},
  "@/lib/whatsapp-media-transcription":{transcribeWhatsAppAudio:async()=>null},
  "@/lib/ai/maia-trigger-runtime":{
    validateMaiaTenantContext:async()=>{},registerMaiaInboundEvent:async()=>({duplicate:complete,event:{id:event}}),
    claimMaiaConversationLock:async()=>true,releaseMaiaConversationLock:async()=>{},recordMaiaRuntimeEvent:async()=>{},
    markMaiaInboundCompleted:async(id)=>{assert.equal(id,event);complete=true;},markMaiaInboundFailed:async()=>assert.fail("unexpected failure"),
  },
 };
 const {maiaProcessInboundMessage:task}=load("src/trigger/maia-runtime.ts",mocks);
 await task.run(payload);
 assert.equal((await task.run(payload)).duplicate,true);
 assert.equal(capture.sends,1);
 assert.equal(capture.ops[0].correlationId,event);
 const [inbound,outbound]=capture.messages;
 assert.equal(inbound.metadata.maia_event_id,event);
 assert.equal(outbound.metadata.metering_execution_anchor,event);
 assert.equal(outbound.metadata.metering_credit_link,"unlinked");
 assert.equal(outbound.metadata.metering_organization_id,org);
 assert.equal(outbound.externalMessageId,"receipt");
});

test("generic Maia links the inbound claim, existing Flux Credit usage and provider acceptance",async()=>{
 const capture={messages:[],credits:[],sends:0};let complete=false;
 const db={
  from(table){
   const data=table==="crm_conversations"?{status:"open"}:table==="crm_customers"||table==="human_handoffs"?null:{id:"record",status:"active"};
   const q={select:()=>q,eq:()=>q,contains:()=>q,in:()=>q,limit:()=>q,order:()=>q,
    maybeSingle:async()=>({data,error:null}),update:()=>q,then(resolve,reject){complete=table==="channel_inbound_events"||complete;return Promise.resolve({data,error:null}).then(resolve,reject);}};
   return q;
  },
  rpc:async(name,args)=>{assert.equal(name,"claim_channel_inbound_event");assert.equal(args.p_organization_id,org);return {data:{id:event,status:complete?"completed":"processing"},error:null};},
 };
 const {tenantWhatsAppInbound:task}=load("src/trigger/tenant-channel-runtime.ts",{
  ...common(capture),"@/lib/supabase/admin":{createAdminClient:()=>db},
  "@/lib/ai-runtime/sdk":{AgentRuntimeSDK:class{}},
  "@/lib/ai-runtime/migration":{internalRuntimeIdentity:()=>({}),runPhase12Agent:async()=>({reply:"Synthetic reply",executionId:execution,model:{provider:"openai",modelKey:"fixture"},toolCalls:[]})},
  "@/lib/flux-ai-metering-core":{preflightChargeableFluxAi:async()=>{},recordChargeableFluxAiUsage:async evidence=>capture.credits.push(evidence)},
  "@/lib/whatsapp-delivery":{sendWhatsAppMessage:async()=>{capture.sends++;return {providerMessageId:"accepted-by-provider"};}},
 });
 const first=await task.run(payload);
 assert.equal(first.runtimeExecutionId,execution);
 assert.equal((await task.run(payload)).duplicate,true);
 assert.equal(capture.credits.length,1);
 assert.equal(capture.sends,1);
 const usage=capture.credits[0],outbound=capture.messages.find(x=>x.direction==="outbound");
 assert.equal(usage.organizationId,org);
 assert.equal(usage.action,"whatsapp_ai");
 assert.equal(usage.metadata.metering_credit_link,"ledger");
 assert.equal(usage.metadata.metering_feature,"core_ai_support");
 assert.equal(usage.metadata.metering_execution_anchor,event);
 assert.equal(outbound.metadata.metering_execution_anchor,event);
 assert.notEqual(usage.metadata.metering_operation_key,outbound.metadata.metering_operation_key);
 assert.equal(outbound.metadata.metering_credit_link,"unlinked");
 assert.equal(outbound.status,"sent"); // Accepted, not delivered.
});

test("registered workflow output links the persisted organization, not a caller's tenant or an endpoint result",async()=>{
 const writes=[],requests=[];
 const {POST}=load("app/api/workflows/run/route.ts",{
   "@/lib/runtime/operation-metering":trace,
   "next/server":{NextResponse:{json:(data,options)=>({data,options})}},
   "@/lib/admin-auth":{getAdminSession:async()=>({})},
   "@/lib/limitless-api-auth":{requireAutomationApiKey:()=>({ok:false})},
   "@/lib/workflow-registry":{
     getWorkflowByKey:async()=>({id:"workflow",organization_id:"legacy-name",organization_uuid:org,endpoint_url:"https://example.invalid",
       status:"active",workflow_key:"synthetic",timeout_seconds:1}),
     createWorkflowRun:async()=>({id:execution,organization_uuid:org}),
     updateWorkflowRun:async(id,patch)=>writes.push({id,patch}),updateWorkflowHeartbeat:async()=>{},
   },
 },"",{fetch:async(url,request)=>{requests.push({url,request});return {ok:true,text:async()=>JSON.stringify({metering_organization_id:foreign})};}});
 await POST({json:async()=>({workflow_key:"synthetic",organization_id:foreign})});
 assert.equal(requests.length,1);
 assert.equal(requests[0].request.headers["x-fluxknight-run-id"],execution);
 const output=writes.find(x=>x.patch.status==="succeeded").patch.output_payload;
 assert.equal(output.metering_organization_id,org);
 assert.equal(output.metering_execution_anchor,execution);
 assert.equal(output.metering_kind,"workflow_execution");
 assert.equal(output.metering_credit_link,"unlinked");
});
