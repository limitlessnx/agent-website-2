import assert from "node:assert/strict";
import test from "node:test";
import { inspectionConfirmationDeliveryLabel, readInspectionConfirmationPilot, verifiedMetaInbound, runPreparedInspectionConfirmation } from "../lib/real-estate-confirmation-delivery.mjs";

const now=Date.parse("2026-12-09T13:00:00Z"), senderId="1234", phone="2348001234567";
const testId="10000000-0000-4000-8000-000000000001";
const expires=new Date(now+1800_000).toISOString();
const env={MAIA_INSPECTION_CONFIRMATION_PILOT:"enabled",MAIA_INSPECTION_CONFIRMATION_ORG_ID:testId,
  MAIA_INSPECTION_CONFIRMATION_INSPECTION_ID:testId, MAIA_INSPECTION_CONFIRMATION_CUSTOMER_ID:testId,
  MAIA_INSPECTION_CONFIRMATION_EXPIRES_AT:expires};
const inbound=(ms=now-1000)=>({customer_phone:"+"+phone,message:"I would like to inspect the property",payload:{phoneNumberId:senderId,timestamp:String(ms/1000)}});

test("default off; exact customer, inspection and workspace with a short expiry are required",()=>{
  assert.equal(readInspectionConfirmationPilot({},now),null);
  assert.equal(readInspectionConfirmationPilot({...env,MAIA_INSPECTION_CONFIRMATION_CUSTOMER_ID:""},now),null);
  assert.equal(readInspectionConfirmationPilot(env,now-7200_000),null);
  assert.equal(readInspectionConfirmationPilot(env,Date.parse(expires)),null);
  assert.equal(readInspectionConfirmationPilot(env,now).customerId,testId);
});

test("same sender and same recipient proof must be recent, exact, and not an opt-out",()=>{
  const verified=(event,sender=senderId,to=phone)=>verifiedMetaInbound({event,phone:to,senderId:sender,now});
  assert.ok(verified(inbound()));
  assert.equal(verified(inbound(now-86400_000)),null);
  assert.equal(verified(inbound(now+1000)),null);
  assert.equal(verified(inbound(),"5678"),null);
  assert.equal(verified(inbound(),senderId,"2348001234568"),null);
  assert.equal(verified({...inbound(),message:"Please do not contact me again"}),null);
  assert.equal(verified({...inbound(),payload:{phoneNumberId:senderId}}),null);
});

function simulate(submit, finish) {
  let held=true, attempts=0;
  let recorded;
  return {
    get attempts(){return attempts}, get recorded(){return recorded},
    run:()=>runPreparedInspectionConfirmation({
      claim:async()=>{if(!held)return false;held=false;return true;},
      submit:async()=>{attempts+=1;return submit();},
      finish:async(result)=>{if(finish)await finish();recorded=result;},
    }),
  };
}

test("concurrent ticks submit once and never claim delivery from provider acceptance",async()=>{
  const test=simulate(()=>({providerMessageId:"wamid.fixture-1"}));
  const states=await Promise.all([test.run(),test.run()]);
  assert.deepEqual(states.map(x=>x.status),["accepted","not_claimed"]);
  assert.equal(test.attempts,1);
  assert.deepEqual(test.recorded,{status:"accepted",providerMessageId:"wamid.fixture-1"});
});

test("Meta billing rejection stays failed and does not retry",async()=>{
  const test=simulate(()=>{throw Object.assign(Error("blocked"),{status:400,code:"131042"});});
  assert.equal((await test.run()).status,"failed");
  assert.equal((await test.run()).status,"not_claimed");
  assert.equal(test.attempts,1);
  assert.deepEqual(test.recorded,{status:"failed",errorCode:"131042"});
});

test("timeouts, missing acknowledgement, and persistence failure never lead to resubmission",async()=>{
  for(const submit of [()=>{throw Error("timed out");},()=>({})]){
    const test=simulate(submit);
    assert.equal((await test.run()).status,"unknown");
    assert.equal((await test.run()).status,"not_claimed");
    assert.equal(test.attempts,1);
  }
  const test=simulate(()=>({providerMessageId:"wamid.fixture-2"}),()=>{throw Error("recording failed");});
  await assert.rejects(test.run(),/recording failed/);
  assert.equal((await test.run()).status,"not_claimed");
  assert.equal(test.attempts,1);
});


test("only a provider delivery or read receipt renders delivered",()=>{
  assert.match(inspectionConfirmationDeliveryLabel("accepted","sent"),/Delivery not verified/);
  assert.match(inspectionConfirmationDeliveryLabel("accepted","failed"),/failed/);
  assert.match(inspectionConfirmationDeliveryLabel("accepted","delivered"),/delivered/);
  assert.match(inspectionConfirmationDeliveryLabel("unknown"),/Delivery not verified/);
  assert.equal(inspectionConfirmationDeliveryLabel("held"),null);
});
