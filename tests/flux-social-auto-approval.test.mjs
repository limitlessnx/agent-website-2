import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import {memoryDb} from "./helpers/social-memory-db.mjs";
function load(file, dependencies={}) {
  const exports={};
  const code=ts.transpileModule(readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(code,{exports,URL,Set,Map,require:name=>dependencies[name]});
  return exports;
}
const readiness=load("lib/social-review-readiness.ts");
const policy=load("lib/social-daily-policy.ts",{"@/lib/social-review-readiness":readiness});
const gate=load("lib/social-auto-approval.ts",{"@/lib/social-daily-policy":policy,"@/lib/social-review-readiness":readiness});
const org=policy.DAILY_ORGANIZATION,brand=policy.DAILY_BRAND;
const now=new Date("2026-12-02T10:00:00Z");
const base={id:"draft",organization_id:org,brand_id:brand,status:"draft",published_at:null,approved_at:null,
  format:"carousel",platforms:["instagram"],title:"A missed customer quote",caption:"A customer asked for a quote. Follow up while they are still waiting.",
  metadata:{carousel_render_status:"ready",carousel_asset_ids:["a","b"]},created_at:"2026-12-01T12:00:00Z",updated_at:"2026-12-01T12:00:00Z"};
test("automatic approvals fail closed on scope, media, links and uncertain claims",()=>{
  assert.equal(gate.automatedPostVerdict(base).ok,true);
  for(const change of [{organization_id:"realty"},{platforms:["instagram","facebook"]},{status:"scheduled"},
    {metadata:{carousel_render_status:"queued",carousel_asset_ids:["a","b"]}},
    {caption:"We guarantee your team a 50% increase in sales this week."},
    {caption:base.caption+" https://bad.example/fake"},{metadata:{...base.metadata,review_rejection_reason:"declined"}}]){
      assert.equal(gate.automatedPostVerdict({...base,...change}).ok,false);
  }
  assert.equal(gate.normalizedCaption(base.caption+" #Fluxknight"),gate.normalizedCaption(base.caption+" #Business"));
});
test("production scope dry-run reports passing and held work without changing posts",async()=>{
  const db=memoryDb({social_posts:[{...base},{...base,id:"duplicate",created_at:"2026-12-01T13:00:00Z"},
    {...base,id:"scheduled",status:"scheduled",caption:"This prior scheduled post must remain where it is."},
    {...base,id:"outside",organization_id:"realty"}],social_schedules:[{post_id:"scheduled",status:"pending",organization_id:org}],social_post_platform_refs:[],
    social_assets:["a","b"].map(id=>({id,organization_id:org,brand_id:brand,post_id:"draft",asset_type:"carousel_slide",status:"ready",mime_type:"image/png",bucket_id:"flux-social-assets",storage_path:org+"/draft/"+id})),
    social_brands:[{id:brand,organization_id:org,metadata:{automatic_approval:{enabled:false}}}]});
  db.storage={from:()=>({createSignedUrl:async()=>({data:{signedUrl:"test-only"}})})};
  const dry=await gate.runInstagramQualityGate(db,now,true);
  assert.equal(dry.passed.join(","),"draft");
  assert.equal(dry.held[0].postId,"duplicate");
  assert.equal(dry.applied,0);
  assert.equal(db.tables.social_posts[0].status,"draft");
  assert.equal((await gate.runInstagramQualityGate(db,now,false)).applied,0);
  db.tables.social_brands[0].metadata.automatic_approval.enabled=true;
  const applied=await gate.runInstagramQualityGate(db,now,false);
  assert.equal(applied.applied,2);
  assert.equal(db.tables.social_posts[0].status,"approved");
  assert.equal(db.tables.social_posts[1].metadata.automatic_approval.result,"held");
  assert.equal(db.tables.social_posts[2].status,"scheduled");
});

test("carousel-only mode gives the same scoped dry run as the live gate, and requires the active updated cover",async()=>{
  const scene={setting:"hotel lobby",action:"Guest compares two booking confirmations",detail:"The receptionist's desk has an unplugged phone"};
  const withCover=(id)=>({...base,id,caption:base.caption+" "+id,metadata:{...base.metadata,carousel_plan:{slides:[{type:"hook",hookScene:scene}]}}});
  const db=memoryDb({
    social_posts:[withCover("new"),withCover("old-asset"),{...base,id:"old-plan"},{...base,id:"reel",format:"reel",status:"approved"},{...base,id:"protected",format:"reel",status:"scheduled"}],
    social_schedules:[{post_id:"protected",status:"pending",organization_id:org}],social_post_platform_refs:[],
    social_assets:["new","old-asset"].flatMap(post_id=>["a","b"].map((id,i)=>({id,post_id,organization_id:org,brand_id:brand,asset_type:"carousel_slide",
      status:"ready",mime_type:"image/png",bucket_id:"flux-social-assets",storage_path:org+"/"+post_id+"/"+id,
      metadata:post_id==="new"&&i===0?{position:1,slide_type:"hook",cover_design:policy.SCENE_LED_CAROUSEL_COVER,generated_from:{hookScene:scene}}:{}}))),
    social_brands:[{id:brand,organization_id:org,metadata:{carousel_only_publishing:true,automatic_approval:{enabled:false}}}]});
  db.storage={from:()=>({createSignedUrl:async()=>({data:{signedUrl:"test-only"}})})};
  const dry=await gate.runInstagramQualityGate(db,now,true);
  assert.equal(dry.passed.join(),"new");
  assert.equal(dry.held.length,3);
  assert.ok(dry.held.some(x=>x.postId==="old-asset"&&/active cover/.test(x.reason)));
  assert.equal(dry.applied,0);
  assert.equal(db.changes.length,0);
  db.tables.social_brands[0].metadata.automatic_approval.enabled=true;
  const applied=await gate.runInstagramQualityGate(db,now,false);
  assert.equal(applied.passed.join(),"new");
  assert.equal(db.tables.social_posts.find(p=>p.id==="new").status,"approved");
  assert.equal(db.tables.social_posts.find(p=>p.id==="reel").metadata.automatic_approval,undefined);
  assert.equal(db.tables.social_posts.find(p=>p.id==="protected").status,"scheduled");
});
