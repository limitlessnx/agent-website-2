const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const crypto = require('node:crypto');
const source = fs.readFileSync('lib/flux-studio-youtube.ts','utf8');
const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const org='11111111-1111-4111-8111-111111111111', user='22222222-2222-4222-8222-222222222222';
const vars={VERCEL_ENV:'production',FLUX_STUDIO_YOUTUBE_ENABLED:'true',FLUX_STUDIO_YOUTUBE_CLIENT_ID:'id',FLUX_STUDIO_YOUTUBE_CLIENT_SECRET:'secret',FLUX_STUDIO_YOUTUBE_REDIRECT_URI:'https://fluxknight.space/api/flux-studio/youtube/callback',FLUX_STUDIO_YOUTUBE_STATE_SECRET:'a'.repeat(32),FLUX_STUDIO_YOUTUBE_ORG_ID:org,FLUX_STUDIO_YOUTUBE_HANDLE:'@Limitlessmindhaven'};
let api, originalFetch;
beforeEach(()=>{ Object.assign(process.env,vars); originalFetch=global.fetch; const exports={}; vm.runInNewContext(js,{exports,require:(name)=>name==='server-only'?{}:require(name),Buffer,process,URL,URLSearchParams,AbortSignal,Date,fetch:(...args)=>global.fetch(...args)}); api=exports; });
afterEach(()=>{global.fetch=originalFetch; for(const key of Object.keys(vars)) delete process.env[key];});
test('authorization binds signed state to the tenant and user and uses PKCE',()=>{
 const a=api.createYouTubeAuthorization(org,user), url=new URL(a.url);
 assert.equal(url.searchParams.get('scope'),'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload');
 assert.equal(url.searchParams.get('code_challenge'),crypto.createHash('sha256').update(a.verifier).digest('base64url'));
 assert.equal(api.verifyYouTubeState(a.state,a.state,org,user),true);
 assert.equal(api.verifyYouTubeState(a.state,a.state,org,'other'),false);
 assert.equal(api.verifyYouTubeState(a.state,a.state+'x',org,user),false);
 assert.equal(api.verifyYouTubeState(a.state+'x',a.state+'x',org,user),false);
 assert.throws(()=>api.createYouTubeAuthorization('other',user));
});
test('only a matching authorized channel yields a refresh token',async()=>{
 const id='UC'+'a'.repeat(22); const auth=api.createYouTubeAuthorization(org,user);
 global.fetch=async url=>({ok:true,json:async()=>String(url).includes('oauth2.googleapis.com')?{access_token:'access',refresh_token:'refresh',scope:'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload'}:{items:[{id,snippet:{title:'Channel'}}]}});
 const result=await api.exchangeAndVerifyYouTube('code',auth.verifier);
 assert.equal(result.channelId,id); assert.equal(result.refreshToken,'refresh');
 global.fetch=async url=>({ok:true,json:async()=>String(url).includes('oauth2.googleapis.com')?{access_token:'access',refresh_token:'refresh',scope:'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload'}:{items:[{id:String(url).includes('mine=true')?'UC'+'b'.repeat(22):id}]}});
 await assert.rejects(api.exchangeAndVerifyYouTube('code',auth.verifier),/does not match/);
});
test('requires offline upload scope and refuses insecure callback in production',async()=>{
 const auth=api.createYouTubeAuthorization(org,user);
 global.fetch=async()=>({ok:true,json:async()=>({access_token:'access',scope:'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload'})});
 await assert.rejects(api.exchangeAndVerifyYouTube('code',auth.verifier),/offline/);
 process.env.FLUX_STUDIO_YOUTUBE_REDIRECT_URI='http://example.com/api/flux-studio/youtube/callback';
 assert.throws(()=>api.youtubeConfig());
});

test('rejects a read-only grant and production authorization in preview',async()=>{const a=api.createYouTubeAuthorization(org,user);global.fetch=async()=>({ok:true,json:async()=>({access_token:'access',refresh_token:'refresh',scope:'https://www.googleapis.com/auth/youtube.readonly'})});await assert.rejects(api.exchangeAndVerifyYouTube('code',a.verifier),/offline/);process.env.VERCEL_ENV='preview';assert.throws(()=>api.youtubeConfig());});
test('analytics consent is separately scoped and the signed purpose cannot be changed',async()=>{
 const a=api.createYouTubeAuthorization(org,user,'analytics'),url=new URL(a.url);
 assert.equal(url.searchParams.get('scope'),'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly');
 assert.equal(api.verifiedYouTubePurpose(a.state,a.state,org,user),'analytics');
 const [part,sig]=a.state.split('.');const payload=JSON.parse(Buffer.from(part,'base64url').toString());payload.purpose='upload';
 const forged=Buffer.from(JSON.stringify(payload)).toString('base64url')+'.'+sig;
 assert.equal(api.verifiedYouTubePurpose(forged,forged,org,user),null);
 const id='UC'+'a'.repeat(22);
 global.fetch=async u=>({ok:true,json:async()=>String(u).includes('oauth2.googleapis.com')?{access_token:'access',refresh_token:'refresh',scope:'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly'}:{items:[{id,snippet:{title:'Channel'}}]}});
 assert.equal((await api.exchangeAndVerifyYouTube('code',a.verifier,'analytics')).channelId,id);
 await assert.rejects(api.exchangeAndVerifyYouTube('code',a.verifier,'upload'),/offline/);
});
