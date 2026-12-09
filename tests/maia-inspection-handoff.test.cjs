/* eslint-disable @typescript-eslint/no-require-imports */
const test=require("node:test");
const assert=require("node:assert/strict");
const load=require("./helpers/load-typescript.cjs");
const LIMITLESS="b15f21b4-5697-4d21-9421-8a34eae3476d";

function fixture(org, handoffFailure=false) {
  const actions=[];
  const saved=new Map(), handoffs=new Map();
  const admin={from(table){
    const q={select(){return q;},eq(){return q;},maybeSingle(){return Promise.resolve({data:table==="organizations"?{slug:"synthetic-realty"}:{id:"synthetic-lead"},error:null});}};
    return q;
  }};
  const request=async input=>{
    actions.push(["request",input]);
    const token=input.idempotencyKey;
    if(!saved.has(token)) saved.set(token,{id:"inspection-"+saved.size,customer_id:"synthetic-client",status:"requested"});
    return saved.get(token);
  };
  const runtime=load("lib/ai/maia-runtime.ts",{
    "@/lib/flux-ai-operation":{},"@/lib/supabase/admin":{createAdminClient:()=>admin},
    "@/lib/ai/maia-estate-tools":{maiaEstateTools:()=>[]},"@/lib/ai/maia-estate-context":{},
    "@/lib/real-estate-access":{isRealEstateOrganization:()=>true},"@/lib/real-estate-inspections":{requestRealEstateInspection:request},
    "@/lib/ai/maia-property-tools":{maiaPropertyTools:()=>[]},"@/lib/ai/maia-hotel-tools":{maiaHotelTools:()=>[]},"@/lib/hotel-communication-policy":{},
    "@/lib/ai/maia-appointment-tools":{maiaAppointmentTools:()=>[]},"@/lib/flux-ai-metering-core":{},
    "@/lib/limitless-inspections":{requestLimitlessInspection:request},"@/lib/human-operations":{createHumanHandoffFromMaia:async input=>{
      actions.push(["handoff",input]);
      if(handoffFailure)throw Error("Synthetic queue unavailable");
      if(!handoffs.has(input.correlationId)) handoffs.set(input.correlationId,{handoffId:"handoff-"+handoffs.size,notificationStatus:"unassigned"});
      return handoffs.get(input.correlationId);
    }},
    "@/lib/ai/limitless-handoff-policy.mjs":{},
  },"export { toolSet };");
  return { actions, saved, handoffs, tool:runtime.toolSet().find(t=>t.name==="request_property_inspection"), ctx:{
    organizationId:org,agentId:"maia-test",externalConversationId:"+15550100000",
    customerId:"synthetic-client",conversationId:"synthetic-conversation",correlationId:"one-whatsapp-message",sessionId:"test-session",
  }};
}

for(const organization of [LIMITLESS,"synthetic-realty-tenant"]){
  test(`${organization===LIMITLESS?"Limitless":"Real estate tenant"} records the day before exactly one correlated handover`,async()=>{
    const f=fixture(organization);
    const args={propertyName:"Synthetic estate",requestedDay:"2030-04-08",requestedAt:"2030-04-08T14:00:00+01:00"};
    const first=await f.tool.execute(args,f.ctx);
    const retry=await f.tool.execute(args,f.ctx);
    assert.equal(first.status,"requested");assert.equal(first.admin_confirmation_required,true);
    assert.equal(first.handoffQueued,true);assert.equal(retry.inspection.id,first.inspection.id);
    assert.equal(f.saved.size,1);assert.equal(f.handoffs.size,1);
    const [[request,input],[handoff,route]]=f.actions;
    assert.equal(request,"request");assert.equal(handoff,"handoff");
    assert.equal(input.requestedDay,"2030-04-08");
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
