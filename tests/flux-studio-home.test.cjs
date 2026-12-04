const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const load=require('./helpers/load-typescript.cjs');
function fixture({context={kind:'system',id:'fluxknight'},user={id:'admin',email:'admin@example.test',email_confirmed_at:'yes'},verified=true,orgs=[{id:'home',slug:'fluxknight',status:'active'}]}={}){
 const calls=[];const api=load(path.resolve('lib/flux-studio-home.ts'),{
 'server-only':{},
 '@/lib/admin-organization-context':{getAdminOrganizationContext:async()=>context},
 '@/lib/supabase/server':{createClient:async()=>({auth:{getUser:async()=>({data:{user},error:null})}})},
 '@/lib/platform-admin-access':{isVerifiedPlatformAdmin:async()=>verified},
 '@/lib/supabase-server-rest':{supabaseServerRequest:async q=>{calls.push(q);if(q.startsWith('organizations?'))return orgs;if(q.startsWith('flux_studio_workspaces?'))return [{enabled:true,channel_name:'Channel',drive_folder_id:'private'}];return [];}}
 },'',{Error});return {api,calls};
}
test('tenant context, anonymous and non-admin are denied before organization data',async()=>{for(const options of [{context:{kind:'tenant',id:'other'}},{context:{kind:'system',id:'gencouv'}},{user:null},{verified:false}]){const f=fixture(options);assert.equal(await f.api.getHomeStudioActor(),null);assert.equal(f.calls.length,0);}});
test('requires exact active home organization and scopes every workspace read',async()=>{for(const orgs of [[],[{id:'wrong',slug:'other',status:'active'}],[{id:'home',slug:'fluxknight',status:'archived'}]]){const f=fixture({orgs});assert.equal(await f.api.getHomeStudioActor(),null);}const f=fixture();const result=await f.api.getHomeStudioOverview();assert.equal(result.state,'ready');assert.ok(f.calls.slice(1).every(q=>q.includes('organization_id=eq.home')));assert.ok(!JSON.stringify(result).includes('private'));});
test('analytics connection is usable only for the verified upload channel',async()=>{
 const prev=process.env.FLUX_STUDIO_YOUTUBE_HANDLE;process.env.FLUX_STUDIO_YOUTUBE_HANDLE='@Limitlessmindhaven';
 try{
  for(const expected of [true,false]){
   const channel='UC'+'a'.repeat(22),api=load(path.resolve('lib/flux-studio-home.ts'),{
   'server-only':{},'@/lib/admin-organization-context':{getAdminOrganizationContext:async()=>({kind:'system',id:'fluxknight'})},
   '@/lib/supabase/server':{createClient:async()=>({auth:{getUser:async()=>({data:{user:{id:'admin',email:'a@example.test'}},error:null})}})},
   '@/lib/platform-admin-access':{isVerifiedPlatformAdmin:async()=>true},
   '@/lib/supabase-server-rest':{supabaseServerRequest:async q=>{if(q.startsWith('organizations?'))return [{id:'home',slug:'fluxknight',status:'active'}];if(q.startsWith('flux_studio_workspaces?'))return [{enabled:true,channel_name:'Channel'}];if(q.includes('provider=eq.flux_studio_youtube_analytics'))return [{status:'configured',configuration:{access:'analytics_readonly',channel_id:expected?channel:'UC'+'b'.repeat(22)}}];if(q.includes('provider=eq.flux_studio_youtube'))return [{status:'configured',configuration:{access:'upload',channel_id:channel,channel_handle:'@Limitlessmindhaven'}}];return [];}}
   });
   const result=await api.getHomeStudioOverview();assert.equal(result.youtubeVerified,true);assert.equal(result.analyticsVerified,expected);
  }
 }finally{if(prev===undefined)delete process.env.FLUX_STUDIO_YOUTUBE_HANDLE;else process.env.FLUX_STUDIO_YOUTUBE_HANDLE=prev;}
});
