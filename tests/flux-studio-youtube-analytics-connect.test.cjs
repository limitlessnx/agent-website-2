const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),load=require('./helpers/load-typescript.cjs');
function fixture(verified=true){
 const calls=[], response={cookies:{set:(...args)=>calls.push(['cookie',...args])}};
 const studio={state:'ready',actor:{organizationId:'org',userId:'admin'},youtubeVerified:verified};
 const api=load(path.resolve('app/api/flux-studio/youtube/connect/route.ts'),{
  'next/server':{NextResponse:Object.assign(function(_body,opts){this.status=opts.status},{redirect:(u)=>{calls.push(['redirect',String(u)]);return response;}})},
  '@/lib/flux-studio-home':{getHomeStudioOverview:async()=>studio},
  '@/lib/flux-studio-youtube':{youtubeConfig:()=>({orgId:'org',callback:'https://fluxknight.space/api/flux-studio/youtube/callback'}),createYouTubeAuthorization:(org,user,purpose)=>{calls.push(['auth',org,user,purpose]);return {url:'https://accounts.google.com/',state:'state',verifier:'verifier'};}}
 },'',{URL});
 const req={url:'https://fluxknight.space/api/flux-studio/youtube/connect',headers:{get:()=> 'https://fluxknight.space'},formData:async()=>({get:()=> 'analytics'})};return {api,req,calls};
}
test('analytics consent requires the existing verified channel',async()=>{const f=fixture(false);await f.api.POST(f.req);assert.equal(f.calls.some(c=>c[0]==='auth'),false);assert.match(f.calls[0][1],/unavailable/);});
test('verified channel starts explicitly scoped analytics consent',async()=>{const f=fixture(true);await f.api.POST(f.req);assert.equal(f.calls.find(c=>c[0]==='auth')[3],'analytics');assert.equal(f.calls.filter(c=>c[0]==='cookie').length,2);});
