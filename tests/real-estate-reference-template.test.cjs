/* eslint-disable @typescript-eslint/no-require-imports */
const test=require('node:test');
const assert=require('node:assert/strict');
const {database,USER_A,USER_B}=require('./helpers/real-estate-template-database.cjs');
const load=require('./helpers/load-typescript.cjs');

async function provision(db,user,name,industry='real-estate') {
  return (await db.query('select provision_client_workspace($1,$2,$3,$4,$5) result',[user,name,name.toLowerCase().replaceAll(' ','-'),industry,'owner@example.test'])).rows[0].result;
}

test('two new real estate owners each receive the complete isolated reference template',async()=>{
 const db=await database();try {
  const a=await provision(db,USER_A,'Haven Homes');const b=await provision(db,USER_B,'Cedar Realty');
  assert.notEqual(a.organization_id,b.organization_id);
  for(const id of [a.organization_id,b.organization_id]) {
   for(const [table,count] of [['organization_template_assignments',1],['agent_families',1],['projects',1],['agents',4],['knowledge_collections',8],['organization_integrations',4]]) {
    assert.equal(Number((await db.query(`select count(*) n from ${table} where organization_id=$1`,[id])).rows[0].n),count,table);
   }
   const workflows=(await db.query('select organization_id,status,metadata from workflow_registry where organization_uuid=$1',[id])).rows;
   assert.equal(workflows.length,7);assert.ok(workflows.every(w=>w.status==='draft'));
   const org=(await db.query('select slug from organizations where id=$1',[id])).rows[0];
   assert.ok(workflows.every(w=>w.organization_id===org.slug));
   const agents=(await db.query('select status,system_prompt from agents where organization_id=$1',[id])).rows;
   assert.ok(agents.every(x=>x.status==='draft'&&!x.system_prompt.includes('Limitless Realty')));
   const integrations=(await db.query('select status,credential_reference from organization_integrations where organization_id=$1',[id])).rows;
   assert.ok(integrations.every(x=>x.status==='disconnected'&&x.credential_reference===null));
  }
  const template=(await db.query("select * from organization_templates where slug='real-estate-ai-suite'")).rows[0];
  assert.equal(template.metadata.reference_organization_slug,'limitless-realty');
  assert.equal(template.metadata.customer_content_included,false);assert.equal(template.metadata.activation_required,true);
  for(const key of ['crm','properties','estates','property_media','inspections','campaigns','followups','payments','installments','handoffs','knowledge','maia','leo','analytics','integrations']) assert.ok(template.modules.includes(key),key);
 } finally {await db.close();}
});

test('retries preserve configured tenant data, paid wallet and trial state without duplicating template records',async()=>{
 const db=await database();try {
  const a=await provision(db,USER_A,'Haven Homes');
  await db.query("update flux_credit_wallets set plan_code='business',balance=777,status='active' where organization_id=$1",[a.organization_id]);
  await db.query("update organizations set metadata=metadata||'{\"workspace_mode\":\"paid\",\"trial_started\":true}'::jsonb where id=$1",[a.organization_id]);
  await db.query("update organization_integrations set status='connected',credential_reference='tenant-owned-secret' where organization_id=$1 and provider='whatsapp'",[a.organization_id]);
  await db.query("update agents set system_prompt='Own approved instructions' where organization_id=$1",[a.organization_id]);
  await Promise.all([provision(db,USER_A,'Haven Homes'),provision(db,USER_A,'Haven Homes')]);
  assert.equal((await db.query('select count(*)::int n from organization_template_assignments')).rows[0].n,1);
  assert.equal((await db.query('select count(*)::int n from workflow_registry')).rows[0].n,7);
  assert.equal((await db.query('select count(*)::int n from audit_logs')).rows[0].n,2);
  assert.equal((await db.query('select balance from flux_credit_wallets')).rows[0].balance,777);
  assert.equal((await db.query('select system_prompt from agents limit 1')).rows[0].system_prompt,'Own approved instructions');
  const result=await provision(db,USER_A,'Haven Homes');assert.equal(result.workspace_mode,'paid');assert.equal(result.trial_started,true);
 } finally {await db.close();}
});

test('missing template fails atomically; other industries retain their existing provisioning behavior',async()=>{
 const db=await database();try {
  await db.query("update organization_templates set status='inactive'");
  await assert.rejects(provision(db,USER_A,'Haven Homes'),/approved real-estate|Active organization template/);
  assert.equal((await db.query('select count(*)::int n from organizations')).rows[0].n,0);
  await provision(db,USER_A,'Studio','photography-studio');
  assert.equal((await db.query('select count(*)::int n from organization_template_assignments')).rows[0].n,0);
 } finally {await db.close();}
});

test('provisioning functions stay service-only and reference SQL is retry-safe',async()=>{
 const db=await database();try {
  for(const role of ['anon','authenticated']) for(const fn of ['provision_client_workspace(uuid,text,text,text,text)','provision_organization_template(uuid,text,uuid)']) {
   assert.equal((await db.query('select has_function_privilege($1,$2,$3) allowed',[role,fn,'execute'])).rows[0].allowed,false);
  }
  await provision(db,USER_A,'Haven Homes');
  await db.exec(require('node:fs').readFileSync('supabase/migrations/'+require('node:fs').readdirSync('supabase/migrations').find(name=>name.endsWith('_real_estate_reference_template.sql')),'utf8'));
  await provision(db,USER_A,'Haven Homes');
  assert.equal((await db.query('select count(*)::int n from workflow_registry')).rows[0].n,7);
 } finally {await db.close();}
});

test('portal real estate authorization never falls back to a platform admin context',async()=>{
 let adminCalls=0;const calls=[];
 const api=load('lib/real-estate-access.ts',{
  '@/lib/admin-auth':{getAdminSession:async()=>{adminCalls++;return {email:'admin@example.test'};}},
  '@/lib/client-auth':{getClientSession:async()=>null},
  '@/lib/admin-organization-scope':{resolveAdminOrganizationScope:async()=>{throw Error('Wrong context');}},
  '@/lib/organization-membership':{},'@/lib/supabase/admin':{},'@/lib/real-estate-organization':{},
 });
 await assert.rejects(api.requireRealEstateAccess('catalog.read','portal'),/Authentication required/);assert.equal(adminCalls,0);assert.equal(calls.length,0);
});

test('shared portal routes stay inside the tenant workspace',()=>{
 const {realEstateWorkspacePaths}=load('lib/real-estate-workspace.ts');const paths=realEstateWorkspacePaths('portal');
 assert.ok(Object.values(paths).every(path=>path.startsWith('/portal')));
 for(const path of Object.values(paths)){const file='app'+path.split('#')[0]+'/page.tsx';assert.ok(require('node:fs').existsSync(file),file);}
});

function accessFixture({permissions=['customers.view'],preview=false,status='active',industry='real-estate',membership=true}={}) {
 const calls=[];const organization={id:'tenant-a',name:'Haven Homes',slug:'haven-homes',status,metadata:{industry_slug:industry}};
 const api=load('lib/real-estate-access.ts',{
  '@/lib/admin-auth':{getAdminSession:async()=>{throw Error('Portal must not query platform admin');}},
  '@/lib/client-auth':{getClientSession:async()=>({organizationId:'tenant-a',userId:USER_A,isAdminPreview:preview})},
  '@/lib/admin-organization-scope':{},
  '@/lib/organization-membership':{
   getOrganizationAccessContext:async(org,user)=>{calls.push(['membership',org,user]);if(!membership)throw Error('Active organization membership required.');return {permissions:new Set(permissions)};},
   assertAnyOrganizationPermission:(access,keys)=>{if(!keys.some(key=>access.permissions.has(key)))throw Error('Permission denied.');},
  },
  '@/lib/supabase/admin':{createAdminClient:()=>({from:table=>({select:()=>({eq:(key,value)=>{calls.push([table,key,value]);return {maybeSingle:async()=>({data:organization,error:null})};}})})})},
  '@/lib/real-estate-organization':load('lib/real-estate-organization.ts'),
 });return {api,calls};
}

test('portal authorization uses the signed membership organization and verifies active real-estate identity',async()=>{
 const {api,calls}=accessFixture();const result=await api.requireRealEstateAccess('catalog.read','portal');
 assert.equal(result.organizationId,'tenant-a');assert.equal(result.isPlatformAdmin,false);
 assert.deepEqual(calls,[['membership','tenant-a',USER_A],['organizations','id','tenant-a']]);
 for(const options of [{status:'archived'},{industry:'hotels'},{membership:false}]) {
  await assert.rejects(accessFixture(options).api.requireRealEstateAccess('catalog.read','portal'),/active real-estate|Active organization membership/);
 }
});

test('catalog, finance and follow-up mutations require their own permissions; previews cannot mutate',async()=>{
 for(const permission of ['catalog.write','knowledge.write','appointments.write','payments.write','followups.write']) {
  await assert.rejects(accessFixture().api.requireRealEstateAccess(permission,'portal'),/Permission denied/);
  await assert.rejects(accessFixture({preview:true}).api.requireRealEstateAccess(permission,'portal'),/read-only/);
 }
 await assert.rejects(accessFixture({permissions:['customers.manage']}).api.requireRealEstateAccess('payments.read','portal'),/Permission denied/);
 const result=await accessFixture({permissions:['billing.manage']}).api.requireRealEstateAccess('payments.write','portal');assert.equal(result.organizationId,'tenant-a');
});

test('new property creation rejects another tenant estate before normalized insert or media upload',async()=>{
 let writes=0;const scopeCalls=[];
 const route=load('app/api/portal/real-estate/properties/route.ts',{
  'next/server':{NextResponse:{json:(body,options={})=>({body,status:options.status||200})}},
  '@/lib/real-estate-access':{requireRealEstateAccess:async(...args)=>{scopeCalls.push(args);return {organizationId:'tenant-a',slug:'haven-homes'};}},
  '@/lib/limitless-property-write':{createPropertyNormalized:async()=>{writes++;return [{id:'new-property'}];}},
  '@/lib/supabase-media':{uploadPublicMedia:async()=>{throw Error('Must not upload');}},
  '@/lib/supabase/admin':{createAdminClient:()=>({from:()=>({select:()=>({eq:()=>({eq:()=>({maybeSingle:async()=>({data:null,error:null})})})})})})},
 });
 const result=await route.POST({headers:{get:()=> 'application/json'},json:async()=>({title:'Own listing',price:'1000',location_area:'Own area',location_city:'Own city',type:'Land',features:'Approved features',description:'Approved description',estate_id:'other-tenant-estate'})});
 assert.equal(result.status,400);assert.equal(writes,0);assert.equal(scopeCalls[0][0],'catalog.write');assert.equal(scopeCalls[0][1],'portal');
});
