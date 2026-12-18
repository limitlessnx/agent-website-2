const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),load=require('./helpers/load-typescript.cjs');
function setup(purpose='analytics'){
 const org='11111111-1111-4111-8111-111111111111',channel='UC'+'a'.repeat(22),calls=[];
 const studio={state:'ready',actor:{organizationId:org,userId:'admin',email:'admin@example.test'},youtubeVerified:true,youtubeChannelId:channel};
 const response={cookies:{set(){}},headers:{set(){}}};
 const api=load(path.resolve('app/api/flux-studio/youtube/callback/route.ts'),{
  'next/server':{NextResponse:{redirect:()=>response}},'@/lib/flux-studio-home':{getHomeStudioOverview:async()=>studio},
  '@/lib/flux-studio-youtube':{youtubeConfig:()=>({callback:'https://fluxknight.space/api/flux-studio/youtube/callback',orgId:org}),verifiedYouTubePurpose:()=>purpose,exchangeAndVerifyYouTube:async()=>({channelId:channel,title:'Channel',handle:'@Limitlessmindhaven',refreshToken:'secret',scope:'scopes'})},
  '@/lib/supabase/admin':{createAdminClient:()=>({from:()=>({select:()=>({eq:(k,v)=>{calls.push([k,v]);return {eq:(k2,v2)=>{calls.push([k2,v2]);return {maybeSingle:async()=>({data:{id:'integration'},error:null})}}}}})}),rpc:async(name,args)=>{calls.push([name,args]);return {data:{ok:true},error:null}}})},
 },'',{URL});
 const request={url:'https://fluxknight.space/api/flux-studio/youtube/callback?code=code',nextUrl:new URL('https://fluxknight.space/api/flux-studio/youtube/callback?code=code&state=state'),cookies:{get:()=>({value:'x'})}};
 return {api,request,calls};
}
test('analytics grant writes to separate provider and does not alter upload configuration',async()=>{const f=setup();await f.api.GET(f.request);assert.ok(f.calls.some(([k,v])=>k==='provider'&&v==='flux_studio_youtube_analytics'));const rpc=f.calls.find(x=>x[0]==='upsert_integration_credentials');assert.equal(rpc[1].p_configuration.access,'analytics_readonly');assert.equal(rpc[1].p_configuration.publishing_enabled,undefined);});
