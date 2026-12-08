const test=require("node:test"), assert=require("node:assert/strict"), path=require("node:path");
const load=require("./helpers/load-typescript.cjs");
const mib=1024*1024, org="15046426-e520-438b-8694-7662a6986efb", id="f01b35a0-1e31-4b88-ba2f-e323a22880ec",channel="UC"+"a".repeat(22);
const etag="f".repeat(32), base={id,organization_id:org,channel_id:channel,sha256:"b".repeat(64),
  storage_etag:etag,storage_parts:null,size_bytes:4096,title:"Private review",description:"",not_before:new Date(0).toISOString(),session_ciphertext:null,visibility:"private",publish_at:null,plan_week:"2026-12-07",media_duration_seconds:5400,quality_sha256:"c".repeat(64),rights_verified:true,technical_pass:true,tags:["coding ambient"]};
function mock(session=null,{partial=false,uncertain=false,job={},publicApproval=false}={}){
  const calls=[], records=[];
  const api=load(path.resolve("lib/flux-studio-automatic-upload.ts"),{
    "server-only":{},
    "@/lib/flux-studio-youtube":{youtubeConfig:()=>({orgId:org,handle:"@Limitlessmindhaven"})},
    "@/lib/flux-studio-upload":{CHUNK_SIZE:4*mib,
      beginUpload:async(a,c,p)=>{calls.push(["begin",p]);return "sealed";},
      transferUpload:async(a,c,s,offset,bytes)=>{calls.push(["transfer",offset,s]);
        if(uncertain) throw Error("response lost");
        if(partial) return {state:"uploaded",privacy:"public",videoId:"abcdefghijk"};
        return {state:"uploaded",privacy:"private",videoId:"abcdefghijk"};}},
    "@/lib/supabase-server-rest":{getServerSupabaseConfig:()=>({url:"https://example.test",key:"fake"}),
      supabaseServerRequest:async(p,i)=>{if(p.startsWith("organization_integrations"))return [{configuration:{channel_id:channel,channel_handle:"@limitlessmindhaven",access:"upload",upload_authorized:true}}]; if(p.startsWith("rpc/")) {calls.push(["claim",JSON.parse(i.body)]);return [{...base,session_ciphertext:session,...job}];} if(p.startsWith("flux_studio_youtube_public_approvals"))return publicApproval?[{active:true}]:[];
        if(i?.method==="GET"&&p.startsWith("flux_studio_youtube_jobs?")){calls.push(["preflight-read",p]);return [];}
        const record=JSON.parse(i.body); calls.push(["update",record]);records.push(record);return [{id}];}},
  },"",{Headers,URL,Request,AbortSignal,Error,fetch:async (url,{headers})=>{
    assert.equal(headers.Range,"bytes=0-4095");const video=Buffer.alloc(4096);video.write("ftyp",4);
    return new Response(video,{status:206,headers:{"content-range":"bytes 0-4095/4096","content-length":"4096",etag}});}});
  return {api,calls,records};
}
test("private worker requires expected hostname, secret and explicit production flag",()=>{
  const {api}=mock();const vars={VERCEL_ENV:"production",FLUX_STUDIO_AUTOMATIC_WORKER_SECRET:"s".repeat(32),FLUX_STUDIO_AUTOMATIC_WORKER_ENABLED:"true"};
  const previous=Object.fromEntries(Object.keys(vars).map(k=>[k,process.env[k]]));Object.assign(process.env,vars);
  try {
    const request=(host,secret)=>new Request("https://"+host+"/api/cron/flux-studio-private-upload",{headers:{Authorization:"Bearer "+secret}});
    assert.equal(api.authorizedFluxStudioWorker(request("fluxknight.space",vars.FLUX_STUDIO_AUTOMATIC_WORKER_SECRET)),true);
    assert.equal(api.authorizedFluxStudioWorker(request("preview.example",vars.FLUX_STUDIO_AUTOMATIC_WORKER_SECRET)),false);
    assert.equal(api.authorizedFluxStudioWorker(request("fluxknight.space","a".repeat(32))),false);
    process.env.VERCEL_ENV="preview";
    assert.equal(api.authorizedFluxStudioWorker(request("fluxknight.space",vars.FLUX_STUDIO_AUTOMATIC_WORKER_SECRET)),false);
  } finally {for(const [k,v] of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});
test("split parts map exact logical offsets and reject wrong part boundaries",()=>{
  const {api}=mock();const job={...base,size_bytes:43*mib,storage_etag:null,storage_parts:[{etag,size:40*mib},{etag,size:3*mib}]};
  assert.doesNotThrow(()=>api.validateJob(job,org,channel));
  const r=api.storageRange(job,40*mib);
  assert.equal(r.suffix,".part-001");assert.equal(r.start,0);assert.equal(r.total,3*mib);assert.equal(r.end,3*mib-1);
  assert.equal(api.storageRange(job,40*mib-262144).end,40*mib-1);
  assert.throws(()=>api.validateJob({...job,storage_parts:[{etag,size:39*mib},{etag,size:4*mib}]},org,channel));
  assert.throws(()=>api.validateJob({...job,not_before:new Date(Date.now()+60000).toISOString()},org,channel));
  assert.throws(()=>api.assertStorageRange(new Headers({"content-range":"bytes 0-10/11","content-length":"11",etag:"x"}),0,10,11,etag));
});
test("the worker writes the sealed session before the first media write, and fixes private unscheduled privacy",async()=>{
  const {api,calls,records}=mock();
  const prior=process.env.FLUX_STUDIO_AUTOMATIC_WORKER_ENABLED;process.env.FLUX_STUDIO_AUTOMATIC_WORKER_ENABLED="true";
  try{
    const output=await api.runFluxStudioUpload();
    assert.equal(output.state,"uploaded");
    assert.equal(calls[0][0],"claim");assert.equal(calls[1][0],"begin");assert.equal(calls[1][1].visibility,"private");assert.equal(calls[1][1].publishAt,null);
    assert.equal(calls[2][1].session_ciphertext,"sealed");
    assert.equal(calls.find(c=>c[0]==="transfer")[1],0);
    assert.equal(records.at(-1).session_ciphertext,null);
  }finally{if(prior===undefined)delete process.env.FLUX_STUDIO_AUTOMATIC_WORKER_ENABLED;else process.env.FLUX_STUDIO_AUTOMATIC_WORKER_ENABLED=prior;}
});
test("an uncertain existing session is held and cannot start a replacement",async()=>{
  const {api,calls,records}=mock("previous",{uncertain:true});
  assert.equal((await api.runFluxStudioUpload()).state,"held");
  assert.equal(calls.some(c=>c[0]==="begin"),false);
  assert.equal(records.at(-1).hold_reason,"resume_or_receipt_unconfirmed");
  assert.equal("session_ciphertext" in records.at(-1),false);
});
test("a non-private receipt is not recorded as successful",async()=>{
  const {api,records}=mock("previous",{partial:true});
  assert.equal((await api.runFluxStudioUpload()).state,"held");
  assert.equal(records.at(-1).hold_reason,"publication_receipt_unconfirmed");
});
test("public rows fail closed without an active approval for the plan week",async()=>{
  const before=process.env.FLUX_STUDIO_PUBLIC_UPLOAD_ENABLED;
  process.env.FLUX_STUDIO_PUBLIC_UPLOAD_ENABLED="true";
  try {
    const {api,calls}=mock(null,{job:{visibility:"public"},publicApproval:false});
    assert.equal((await api.runFluxStudioUpload()).state,"held");
    assert.equal(calls.some(c=>c[0]==="begin"),false);
  } finally {if(before===undefined)delete process.env.FLUX_STUDIO_PUBLIC_UPLOAD_ENABLED;else process.env.FLUX_STUDIO_PUBLIC_UPLOAD_ENABLED=before;}
});
test("planned public publication uses the exact planned timestamp and requires matching receipt",()=>{
  const {api}=mock();const publish_at=new Date(Date.now()+3600000).toISOString();
  const job={...base,visibility:"public",publish_at};
  assert.equal(api.youtubeMetadata(job).visibility,"private");
  assert.equal(api.youtubeMetadata(job).publishAt,publish_at);
  assert.equal(api.matchingReceipt(job,{state:"uploaded",videoId:"abcdefghijk",privacy:"private",publishAt:publish_at}),true);
  assert.equal(api.matchingReceipt(job,{state:"uploaded",videoId:"abcdefghijk",privacy:"private"}),false);
  assert.throws(()=>api.validateJob({...job,rights_verified:false},org,channel));
});
test("queued tags pass through the real YouTube upload validator",()=>{
  const {api}=mock();
  const series=load(path.resolve("lib/flux-studio-series.ts"),{},"",{TextEncoder});
  const {normalizeUpload}=load(path.resolve("lib/flux-studio-upload.ts"),{
    "server-only":{},
    "@/lib/flux-studio-youtube":{},
    "@/lib/flux-studio-series":series,
    "@/lib/supabase-server-rest":{},
  });
  const tags=["tokyo night","deep focus music","coding ambient"];
  const job={...base,visibility:"public",publish_at:new Date(Date.now()+3600000).toISOString(),tags};
  const {metadata}=normalizeUpload(api.youtubeMetadata(job));
  assert.deepEqual(Array.from(metadata.snippet.tags),tags);
  assert.equal(metadata.status.privacyStatus,"private");
  assert.equal(metadata.status.publishAt,job.publish_at);
  assert.equal(normalizeUpload(api.youtubeMetadata({...base,tags:[]})).metadata.snippet.tags,undefined);
});
test("continuation passes only the exact job key to the server-side claim",async()=>{
  const {api,calls}=mock("existing");
  assert.equal((await api.runFluxStudioUpload(id)).state,"uploaded");
  assert.equal(calls.find(c=>c[0]==="claim")[1].p_job_id,id);
  assert.equal(calls.some(c=>c[0]==="begin"),false);
  await assert.rejects(()=>api.runFluxStudioUpload("anything else"),/Invalid continuation job/);
});

test("the daily path fails closed without a start date and the public switch",async()=>{
 const {api,calls}=mock();
 const known=["FLUX_STUDIO_PUBLIC_UPLOAD_ENABLED","FLUX_STUDIO_DAILY_RELEASE_START"];
 const old=known.map(k=>process.env[k]);
 try{
   for(const k of known)delete process.env[k];
   assert.equal((await api.runFluxStudioUpload(undefined,true)).state,"disabled");
   process.env.FLUX_STUDIO_PUBLIC_UPLOAD_ENABLED="true";
   assert.equal((await api.runFluxStudioUpload(undefined,true)).state,"disabled");
   assert.deepEqual(calls,[]);
 }finally{known.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]);}
});
test("the daily dispatcher uses only the purpose-built claim and cutoff",async()=>{
 const {api,calls}=mock();
 const known=["FLUX_STUDIO_PUBLIC_UPLOAD_ENABLED","FLUX_STUDIO_DAILY_RELEASE_START"];
 const old=known.map(k=>process.env[k]);
 try{
   process.env.FLUX_STUDIO_PUBLIC_UPLOAD_ENABLED="true";
   process.env.FLUX_STUDIO_DAILY_RELEASE_START="2026-12-08";
   await assert.rejects(api.runFluxStudioUpload(undefined,true),/Unexpected release plan row/);
   assert.equal(calls[0][1].p_start_date,"2026-12-08");
   assert.equal(calls[0][1].p_job_id,undefined);
   assert.ok(!calls.some(c=>c[0]==="begin"));
 }finally{known.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]);}
});
test("a missed scheduled release may be reconciled but media may not be sent late",()=>{
 const {api}=mock();
 const target="2026-12-08T09:00:00Z", at=Date.parse(target);
 assert.throws(()=>api.assertPublicationWindow(target,at+60000),/too close or missed/);
 assert.throws(()=>api.assertPublicationWindow(target,at-120000),/too close or missed/);
 assert.doesNotThrow(()=>api.assertPublicationWindow(target,at-121000));
});

test("publishing preflight only reads channel integration and scoped queue rows",async()=>{
  const {api,calls,records}=mock();
  const output=await api.verifyFluxStudioPublishingPreflight();
  assert.equal(output.state,"preflight_ok");
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],"preflight-read");
  assert.ok(calls[0][1].includes("organization_id=eq."+org));
  assert.ok(calls[0][1].includes("channel_id=eq."+channel));
  assert.equal(records.length,0);
});
