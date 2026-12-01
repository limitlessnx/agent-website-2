const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const load=require('./helpers/load-typescript.cjs');
const organizationId='10000000-0000-4000-8000-000000000001';
function fixture({session={organizationId,userId:'actor'},roles=['owner'],status='active',enabled=true,fail=false}={}){
 const calls=[];
 const studio=load(path.resolve('lib/flux-studio.ts'),{
  '@/lib/client-auth':{getClientSession:async()=>session},
  '@/lib/organization-membership':{getOrganizationAccessContext:async(org,user)=>{assert.equal(org,organizationId);assert.equal(user,'actor');return {roles}}},
  '@/lib/supabase-server-rest':{supabaseServerRequest:async(query)=>{calls.push(query);if(fail)throw Error('private error');if(query.startsWith('organizations?'))return [{status}];if(query.startsWith('flux_studio_workspaces?'))return [{channel_name:'Test',enabled,drive_folder_id:'private-folder'}];if(query.startsWith('flux_studio_productions?'))return [{id:'own',title:'Track'}];return [{id:'ok',production_id:'own'},{id:'foreign',production_id:'other'}];}}
 },'',{Error});
 return {studio,calls};
}
test('anonymous, preview and non-owner never read studio data',async()=>{
 for(const opts of [{session:null},{session:{organizationId,userId:'actor',isAdminPreview:true}},{roles:['manager']}]){
  const f=fixture(opts);assert.equal((await f.studio.getFluxStudioOverview()).state,'denied');assert.equal(f.calls.length,0);
 }
});
test('disabled or inactive organization does not read assets or jobs',async()=>{
 for(const [opts,expected] of [[{enabled:false},'disabled'],[{status:'archived'},'denied']]){
  const f=fixture(opts);assert.equal((await f.studio.getFluxStudioOverview()).state,expected);assert.ok(f.calls.every(q=>!q.includes('flux_studio_assets')&&!q.includes('flux_studio_productions')));
 }
});
test('all reads bind to session tenant and filter foreign production references',async()=>{
 const f=fixture();const data=await f.studio.getFluxStudioOverview();assert.equal(data.state,'ready');assert.equal(data.assets.length,1);assert.equal(data.assets[0].id,'ok');assert.equal(data.driveConfigured,true);assert.ok(!JSON.stringify(data).includes('private-folder'));assert.ok(f.calls.slice(1).every(q=>q.includes('organization_id=eq.'+organizationId)));
});
test('backend errors fail closed without leaking error detail',async()=>{const f=fixture({fail:true});assert.equal(JSON.stringify(await f.studio.getFluxStudioOverview()),'{"state":"unavailable"}');});
