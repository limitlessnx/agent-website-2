const test=require("node:test"),assert=require("node:assert/strict"),path=require("node:path");
const load=require("./helpers/load-typescript.cjs");
const api=load(path.resolve("lib/flux-studio-channel-profile.ts"));
const valid={name:"Channel two",handle:"@NewBrand",creative_brief:"Original music for creative work",weekly_target:7,target_duration_minutes:60,monthly_budget_cents:5000};
test("normalizes handle and ignores caller-provided org, credentials or activation",()=>{
 const result=api.parseChannelProfile({...valid,organization_id:"other",refresh_token:"fake",automation_enabled:true});
 assert.equal(result.handle,"@newbrand");assert.equal(result.name,valid.name);
 for(const key of ["organization_id","refresh_token","automation_enabled"])assert.ok(!(key in result));
});
test("rejects primary and malformed handles and invalid planning values",()=>{
 for(const patch of [{handle:"@Limitlessmindhaven"},{handle:"@a"},{handle:"https://youtube.com"},{weekly_target:8},{weekly_target:1.2},{target_duration_minutes:0},{monthly_budget_cents:-1},{creative_brief:"x"}])assert.throws(()=>api.parseChannelProfile({...valid,...patch}));
 assert.throws(()=>api.parseChannelProfile(valid,"@newbrand"));
});
test("capacity only represents plans and counts missing budgets",()=>{
 const cap=api.plannedCapacity([api.parseChannelProfile(valid),api.parseChannelProfile({...valid,handle:"@brand3",monthly_budget_cents:null})]);
 assert.equal(cap.weeklyVideos,14);assert.equal(cap.weeklyMinutes,840);assert.equal(cap.declaredMonthlyBudgetCents,5000);assert.equal(cap.unbudgetedChannels,1);
});
test("disabled or unauthorized registry cannot write",async()=>{
 const calls=[];
 const read=load(path.resolve("lib/flux-studio-channel-registry.ts"),{"server-only":{},"@/lib/flux-studio-home":{getHomeStudioActor:async()=>null},"@/lib/supabase-server-rest":{supabaseServerRequest:async(...args)=>{calls.push(args);return [];}},"@/lib/flux-studio-channel-profile":api},"",{process:{env:{VERCEL_ENV:"production",FLUX_STUDIO_CHANNEL_REGISTRY_ENABLED:"true"}}});
 await assert.rejects(read.createChannelDraft(valid));assert.equal(calls.length,0);
 const disabled=load(path.resolve("lib/flux-studio-channel-registry.ts"),{"server-only":{},"@/lib/flux-studio-home":{getHomeStudioActor:async()=>({organizationId:"home",userId:"admin"})},"@/lib/supabase-server-rest":{supabaseServerRequest:async(...args)=>{calls.push(args);return [{enabled:true}];}},"@/lib/flux-studio-channel-profile":api},"",{process:{env:{VERCEL_ENV:"preview",FLUX_STUDIO_CHANNEL_REGISTRY_ENABLED:"true"}}});
 await assert.rejects(disabled.createChannelDraft(valid));assert.equal(calls.length,0);
});
test("draft insertion uses verified server organization and never creates a publishing job",async()=>{
 const calls=[];
 const registry=load(path.resolve("lib/flux-studio-channel-registry.ts"),{"server-only":{},"@/lib/flux-studio-home":{getHomeStudioActor:async()=>({organizationId:"home",userId:"admin"})},"@/lib/supabase-server-rest":{supabaseServerRequest:async(q,init)=>{calls.push({q,init});return init?[{id:"draft-id"}]:[{enabled:true}];}},"@/lib/flux-studio-channel-profile":api},"",{process:{env:{VERCEL_ENV:"production",FLUX_STUDIO_CHANNEL_REGISTRY_ENABLED:"true"}}});
 assert.equal(await registry.createChannelDraft({...valid,organization_id:"wrong",created_by:"wrong"}),"draft-id");
 const data=JSON.parse(calls[1].init.body);assert.equal(data.organization_id,"home");assert.equal(data.created_by,"admin");assert.equal(calls.length,2);assert.match(calls[1].q,/^flux_studio_channel_drafts/);
});
