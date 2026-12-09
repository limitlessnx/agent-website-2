/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./helpers/load-typescript.cjs');
function harness() {
  const queries=[],propertyScopes=[],reminderScopes=[];
  const admin={from(table){
    const query={table,filters:[]};queries.push(query);
    const b={};
    for(const method of ['select','eq','is','order','limit','not','in']) b[method]=(...args)=>{query.filters.push([method,...args]);return b;};
    function result(){
      const org=query.filters.find(f=>f[0]==='eq'&&f[1]==='organization_id')?.[2];
      let data=[];
      if(table==='payment_plans') data=[{id:`${org}-plan`,agreed_price:100,total_paid:25,outstanding_balance:75,status:'active',client_name:org}];
      if(table==='payment_records'){
        const ids=query.filters.find(f=>f[0]==='in'&&f[1]==='payment_plan_id')?.[2];
        assert.ok(ids?.length);data=ids.map(id=>({payment_plan_id:id,amount:25,payment_date:'2026-12-01'}));
      }
      return {data,error:null};
    }
    b.maybeSingle=()=>Promise.resolve({data:null,error:null});
    b.then=(resolve,reject)=>Promise.resolve(result()).then(resolve,reject);return b;
  }};
  const mod=load('lib/admin-organization-data.ts',{
    '@/lib/supabase/admin':{createAdminClient:()=>admin},
    '@/lib/workflow-registry':{},
    '@/lib/limitless-data':{getProperties:async(limit,id)=>{assert.equal(limit,150);assert.ok(id);propertyScopes.push(id);return [{id:`${id}-property`,title:id,status:'active'}];}},
    '@/lib/social-real-estate-policy':{isRealtySocialBrand:()=>false},
    '@/lib/real-estate-site-visits':{getSiteVisits:async()=>[]},
    '@/lib/real-estate-attention':{getRealEstateAttention:async()=>({followups:0})},
    '@/lib/lead-followup-state':{getLeadFollowupStates:async()=>({})},
    '@/lib/installment-reminder-counts':{getInstallmentReminderCounts:async id=>{reminderScopes.push(id);return {activePlans:0};}},
  });
  return {mod,queries,propertyScopes,reminderScopes};
}
test('reference home data uses each explicit tenant for catalog, finance, media, viewings and reminders',async()=>{
 const h=harness();
 for(const organizationId of ['tenant-a','tenant-b']){
  const s=await h.mod.getRealEstateOperationalSnapshot({organizationId,name:organizationId});
  assert.equal(s.limitlessDashboard.properties.items[0].title,organizationId);
  assert.equal(s.limitlessDashboard.financial.collected,25);
 }
 assert.deepEqual(h.propertyScopes,['tenant-a','tenant-b']);
 assert.deepEqual(h.reminderScopes,['tenant-a','tenant-b']);
 for(const q of h.queries){
  if(q.table==='payment_records')continue;
  assert.ok(q.filters.some(f=>f[0]==='eq'&&f[1]==='organization_id'&&['tenant-a','tenant-b'].includes(f[2])),q.table);
 }
});
test('restricted roles retain the reference layout without querying financial or appointment records',async()=>{
 const h=harness();const s=await h.mod.getRealEstateOperationalSnapshot({organizationId:'viewer-tenant',name:'Viewer'},{financial:false,appointments:false});
 assert.equal(s.limitlessDashboard.financialAvailable,false);
 assert.equal(h.queries.some(q=>['payment_plans','payment_records','appointments'].includes(q.table)),false);
 assert.equal(h.reminderScopes.length,0);
});
test('unavailable organization context cannot fall back to the reference tenant',async()=>{
 const h=harness();await assert.rejects(h.mod.getRealEstateOperationalSnapshot({organizationId:'unavailable:tenant',name:'Missing'}),/Active organization/);
 assert.equal(h.queries.length,0);assert.equal(h.propertyScopes.length,0);
});

test('customer home never includes administrator-only notification audiences',async()=>{
 const h=harness();await h.mod.getRealEstateOperationalSnapshot({organizationId:'customer-tenant',name:'Customer'},{financial:true,appointments:true,customerAudience:true});
 const notice=h.queries.find(q=>q.table==='dashboard_notifications');
 assert.ok(notice.filters.some(f=>f[0]==='in'&&f[1]==='audience'&&JSON.stringify(f[2])==='["customer","both"]'));
});

test('shared sidebar destinations stay within the tenant portal and respect capabilities',()=>{
 const paths=load('lib/real-estate-workspace.ts');
 const navigation=load('lib/real-estate-navigation.ts',{'./real-estate-workspace':paths});
 const caps={customers:true,conversations:true,systems:true,appointments:true,analytics:true,billing:true,team:true,support:true};
 const groups=navigation.realEstateTenantNavigation(caps);
 const items=groups.flatMap(g=>g.sections.flatMap(s=>s.items));
 assert.ok(items.length>15);assert.ok(items.every(item=>item.href.startsWith('/portal')));
 assert.equal(items.find(item=>item.href==='/portal').exact,true);
 const restricted=navigation.realEstateTenantNavigation(Object.fromEntries(Object.keys(caps).map(key=>[key,false])));
 const destinations=restricted.flatMap(g=>g.sections.flatMap(s=>s.items.map(item=>item.href)));
 for(const href of ['/portal/billing','/portal/team','/portal/real-estate/payments','/portal/customers'])assert.equal(destinations.includes(href),false);
});
