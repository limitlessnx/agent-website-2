import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";
function load(path){
  const exports={};
  const code=ts.transpileModule(readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(code,{exports,Number,Set});
  return exports;
}
const pilot=load("lib/social-reel-music-only.ts"), readiness=load("lib/social-review-readiness.ts");
test("music-only pilot covers only the explicitly identified unapproved Fluxknight Reels",()=>{
  const post={id:"2177a4ba-3c1e-4fc5-8fd2-ab2f4c08f8a2",organization_id:pilot.MUSIC_ONLY_REEL_ORG,brand_id:pilot.MUSIC_ONLY_REEL_BRAND,status:"review",format:"reel"};
  assert.equal(pilot.isMusicOnlyPilotPost(post),true);
  for(const variation of [{organization_id:"other"},{id:"another-post"},{status:"scheduled"},{status:"approved"}]) assert.equal(pilot.isMusicOnlyPilotPost({...post,...variation}),false);
  assert.equal(pilot.musicOnlyTimeline({scenes:[{duration_seconds:5}]}).totalDurationSeconds,5);
  assert.equal(pilot.musicOnlyTimeline({scenes:[{duration_seconds:5}]}).clips.length,0);
  assert.throws(()=>pilot.musicOnlyTimeline({scenes:[{duration_seconds:-1}]}),/duration/);
});
test("approval requires a verified export and cleared track without changing narrated approval",()=>{
  const metadata={reel_asset_id:"video",reel_render_status:"ready",reel_audio_verified:true,reel_music_status:"ready",reel_music_asset_id:"track",reel_captions_enabled:false,reel_audio_mode:"music_only",reel_voice_review_status:"not_required"};
  const verify=overrides=>readiness.getSocialReviewReadiness({format:"reel",metadata:{...metadata,...overrides}}).ready;
  assert.equal(verify({}),true);
  assert.equal(verify({reel_music_asset_id:null}),false);
  assert.equal(verify({reel_audio_verified:false}),false);
  assert.equal(verify({reel_audio_mode:"narrated"}),false);
});
