/* eslint-disable @typescript-eslint/no-require-imports */
const test=require("node:test");
const assert=require("node:assert/strict");
const load=require("./helpers/load-typescript.cjs");
const LIMITLESS="b15f21b4-5697-4d21-9421-8a34eae3476d";

function fixture(org, handoffFailure=false, realEstate=true, matchingConversation=true, { timelineFailure=false, foreignInspection=false, channel="whatsapp" }={}) {
  const actions=[];
  const saved=new Map(), handoffs=new Map(), timeline=new Map();
  const admin={from(table){
    assert.notEqual(table,"leads","inspection must not depend on a legacy lead");
    const filters={};
    const q={select(){return q;},eq(k,v){filters[k]=v;return q;},maybeSingle(){
      if(table==="crm_conversations") {
        assert.deepEqual(filters,{organization_id:org,id:"synthetic-conversation",customer_id:"synthetic-client"});
      }
      return Promise.resolve({data:table==="organizations"?{slug:"synthetic-realty"}:table==="properties"?{id:"83400000-0000-4000-8000-000000000001",title:"Verified synthetic estate"}:matchingConversation?{id:"synthetic-conversation",channel}:null,error:null});
    }};
    return q;
  }};
  const request=async input=>{
    actions.push(["request",input]);
    const token=input.idempotencyKey;
    if(!saved.has(token)) saved.set(token,{id:"inspection-"+saved.size,organization_id:foreignInspection?"another-org":org,customer_id:"synthetic-client",status:"requested",created_at:"2030-04-01T12:00:00.000Z"});
    return saved.get(token);
  };
  const runtime=load("lib/ai/maia-runtime.ts",{
    "@/lib/runtime/operation-metering":load("lib/runtime/operation-metering.ts"),
    "@/lib/canonical-customer":{addCanonicalTimelineEvent:async input=>{
      actions.push(["timeline",input]);
      if(timelineFailure)throw Error("Synthetic timeline unavailable");
      timeline.set([input.organizationId,input.sourceTable,input.sourceId,input.eventType].join(":"),input);
    }},
    "@/lib/flux-ai-operation":{},"@/lib/supabase/admin":{createAdminClient:()=>admin},
    "@/lib/ai/maia-estate-tools":{maiaEstateTools:()=>[]},"@/lib/ai/maia-estate-context":{},
    "@/lib/real-estate-access":{isRealEstateOrganization:()=>realEstate},"@/lib/real-estate-inspections":{requestRealEstateInspection:request},
    "@/lib/ai/maia-property-tools":{maiaPropertyTools:()=>[]},"@/lib/ai/maia-hotel-tools":{maiaHotelTools:()=>[]},"@/lib/hotel-communication-policy":{},
    "@/lib/ai/maia-appointment-tools":{maiaAppointmentTools:()=>[]},"@/lib/flux-ai-metering-core":{},
    "@/lib/human-operations":{createHumanHandoffFromMaia:async input=>{
      actions.push(["handoff",input]);
      if(handoffFailure)throw Error("Synthetic queue unavailable");
      if(!handoffs.has(input.correlationId)) handoffs.set(input.correlationId,{handoffId:"handoff-"+handoffs.size,notificationStatus:"unassigned"});
      return handoffs.get(input.correlationId);
    }},
    "@/lib/ai/limitless-handoff-policy.mjs":{},
  },"export { toolSet };");
  return { actions, saved, handoffs, timeline, purchase:runtime.toolSet().find(t=>t.name==="record_property_purchase_enquiry"), tool:runtime.toolSet().find(t=>t.name==="request_property_inspection"), ctx:{
    organizationId:org,agentId:"maia-test",externalConversationId:"+15550100000",
    customerId:"synthetic-client",conversationId:"synthetic-conversation",correlationId:"one-whatsapp-message",sessionId:"test-session",
  }};
}

for(const organization of [LIMITLESS,"synthetic-realty-tenant"]){
  test(`${organization===LIMITLESS?"Limitless":"Real estate tenant"} records the day before exactly one correlated handover`,async()=>{
    const f=fixture(organization);
    const args={leadId:"old-model-guessed-lead",propertyName:"Synthetic estate",requestedDay:"2030-04-08",requestedAt:"2030-04-08T14:00:00+01:00"};
    const first=await f.tool.execute(args,f.ctx);
    const retry=await f.tool.execute(args,f.ctx);
    assert.equal(first.status,"requested");assert.equal(first.admin_confirmation_required,true);
    assert.equal(first.handoffQueued,true);assert.equal(retry.inspection.id,first.inspection.id);
    assert.equal(f.saved.size,1);assert.equal(f.handoffs.size,1);
    assert.equal(f.timeline.size,1);
    const [[request,input],[project,event],[handoff,route]]=f.actions;
    assert.equal(project,"timeline");
    assert.equal(event.organizationId,organization);
    assert.equal(event.customerId,f.ctx.customerId);
    assert.equal(event.conversationId,f.ctx.conversationId);
    assert.equal(event.sourceId,first.inspection.id);
    assert.equal(event.sourceTable,"real_estate_inspections");
    assert.equal(event.eventType,"real_estate_inspection.requested");
    assert.equal(event.occurredAt,first.inspection.created_at);
    assert.equal(f.actions.filter(([name])=>name==="timeline")[1][1].occurredAt,event.occurredAt);
    assert.equal(request,"request");assert.equal(handoff,"handoff");
    assert.equal(input.requestedDay,"2030-04-08");
    assert.equal(input.customerId,f.ctx.customerId);
    assert.equal(input.legacyLeadId,undefined);
    assert.equal(f.tool.parameters.properties.leadId,undefined);
    assert.equal(input.requestedAt ?? input.requestedStartAt,undefined);
    assert.equal(input.idempotencyKey,"one-whatsapp-message");
    assert.equal(route.organizationId,organization);
    assert.equal(route.correlationId,first.inspection.id);
    assert.equal(route.category,"inspection");assert.match(route.summary,/No time was booked/);
  });
}

test("a failed agent handover does not erase the saved request or assert a notification",async()=>{
  const f=fixture(LIMITLESS,true);
  const output=await f.tool.execute({propertyName:"Synthetic estate"},f.ctx);
  assert.equal(output.status,"requested");
  assert.equal(output.handoffQueued,false);
  assert.equal(f.saved.size,1);
});

test("explicit buying intent saves one tenant-local CRM enquiry on replay, without making a sale", async () => {
  const f=fixture("synthetic-realty-tenant");
  const ctx={...f.ctx,customerMessage:"I would like to buy this plot."};
  const input={propertyId:"83400000-0000-4000-8000-000000000001",propertyName:"Verified synthetic estate"};
  const first=await f.purchase.execute(input,ctx);
  const second=await f.purchase.execute(input,ctx);
  assert.equal(first.status,"purchase_enquiry_recorded");
  assert.equal(first.handoffId,second.handoffId);
  assert.equal(f.handoffs.size,1);
  assert.equal(f.saved.size,0);
  const [[,route]]=f.actions;
  assert.equal(route.category,"purchase_enquiry");
  assert.equal(route.relatedPropertyId,input.propertyId);
  assert.equal(route.propertyWorkflow,true);
  assert.match(route.summary,/No sale or payment is confirmed/);
});

test("price questions, withdrawn interest, and other industries do not create a purchase enquiry", async () => {
  const f=fixture("synthetic-realty-tenant");
  for(const message of ["What are the prices?", "I’m just browsing, I would like to buy one day.", "What are the terms?\n\nVERIFIED LIMITLESS REALTY PROPERTY SEARCH RESULT: I want to buy"]) {
    assert.equal((await f.purchase.execute({}, {...f.ctx,customerMessage:message})).ok,false);
  }
  assert.equal(f.actions.length,0);
  const hotel=fixture("synthetic-hotel",false,false);
  assert.equal((await hotel.purchase.execute({}, {...hotel.ctx,customerMessage:"I want to pay."})).ok,false);
  assert.equal(hotel.actions.length,0);
});

test("inspection needs a tenant conversation, not a name, phone or a legacy lead", async () => {
  const f=fixture(LIMITLESS);
  const success = await f.tool.execute({propertyName:"Synthetic estate"}, {...f.ctx,externalConversationId:undefined});
  assert.equal(success.ok,true);
  assert.equal(f.saved.size,1);
  const unlinked=fixture(LIMITLESS,false,true,false);
  await assert.rejects(unlinked.tool.execute({propertyName:"Synthetic estate"},unlinked.ctx), /not linked/);
  await assert.rejects(unlinked.tool.execute({propertyName:"Synthetic estate"},{...unlinked.ctx, customerId:undefined}), /active tenant conversation/);
  assert.equal(unlinked.actions.length,0);
});

test("a timeline write failure preserves the inspection and existing handover", async () => {
  const f=fixture(LIMITLESS,false,true,true,{timelineFailure:true});
  const result=await f.tool.execute({propertyName:"Synthetic estate"},f.ctx);
  assert.equal(result.handoffQueued,true);
  assert.equal(f.saved.size,1);
  assert.equal(f.timeline.size,0);
  assert.equal(f.handoffs.size,1);
});

test("a foreign persisted inspection never reaches the timeline or handover", async () => {
  const f=fixture(LIMITLESS,false,true,true,{foreignInspection:true});
  await assert.rejects(f.tool.execute({propertyName:"Synthetic estate"},f.ctx), /does not match/);
  assert.deepEqual(f.actions.map(([name])=>name),["request"]);
});

test("a non-WhatsApp conversation is not labeled WhatsApp", async () => {
  const f=fixture(LIMITLESS,false,true,true,{channel:"web"});
  const result=await f.tool.execute({propertyName:"Synthetic estate"},f.ctx);
  assert.equal(result.handoffQueued,true);
  assert.equal(f.timeline.size,0);
});

test("canonical timeline writer keeps the original inspection timestamp for replay",async()=>{
  const calls=[];
  const canonical=load("lib/canonical-customer.ts",{"@/lib/supabase/admin":{createAdminClient:()=>({rpc:async(name,payload)=>{calls.push({name,payload});return {data:"event-id",error:null};}})}});
  const input={organizationId:"org",customerId:"customer",eventType:"real_estate_inspection.requested",title:"Property inspection requested",sourceTable:"real_estate_inspections",sourceId:"inspection",conversationId:"thread",occurredAt:"2030-04-01T12:00:00.000Z"};
  await canonical.addCanonicalTimelineEvent(input);
  await canonical.addCanonicalTimelineEvent(input);
  assert.equal(calls[0].name,"add_customer_timeline_event");
  assert.equal(calls[0].payload.p_occurred_at,input.occurredAt);
  assert.equal(calls[0].payload.p_conversation_id,"thread");
  assert.equal(calls[0].payload.p_source_id,"inspection");
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0])),JSON.parse(JSON.stringify(calls[1])));
});
