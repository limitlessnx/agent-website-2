/* eslint-disable @typescript-eslint/no-require-imports */
const test=require('node:test'),assert=require('node:assert/strict'),load=require('./helpers/load-typescript.cjs');
const org='05737e03-f8f0-4202-8e9b-0a8982a1091c',other='aaaaaaaa-1111-4111-8111-111111111111';
const batch='dddddddd-1111-4111-8111-111111111111',first='bbbbbbbb-1111-4111-8111-111111111111',second='bbbbbbbb-2222-4222-8222-222222222222',outside='bbbbbbbb-3333-4333-8333-333333333333';
class RequestError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const constants={GENCOUV_UUID:/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,GENCOUV_EMAIL:/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/,GencouvRequestError:RequestError,gencouvError:e=>({message:e.message,status:e.status||503}),gencouvPrivateHeaders:{}};
const summaries=load('lib/gencouv-imports.ts');
const resolver=load('lib/gencouv-import-audience.ts',{'@/lib/gencouv-admin':constants,'@/lib/gencouv-imports':summaries});
const run=(extra={})=>({id:batch,organization_id:org,source:'dashboard',status:'completed',started_at:'2026-11-28T18:49:41.000Z',records_read:2,records_written:0,metadata:{import_kind:'document_import',filename:'synthetic.csv',contact_ids:[first,second],result:{imported:0,already_saved:2}},...extra});
function fixture(tables={}){
 const filters=[],reads=[];return {filters,reads,db:{from(table){reads.push(table);let rows=[...(tables[table]||[])],error=null;
 const q={select:()=>q,eq:(key,value)=>{filters.push([table,key,value]);rows=rows.filter(row=>key.startsWith('metadata->>')?row.metadata?.[key.slice(11)]===value:row[key]===value);return q;},not:()=>q,order:()=>q,limit:()=>q,in:(key,values)=>{rows=rows.filter(row=>values.includes(row[key]));return q;},maybeSingle:async()=>({data:rows[0]||null,error}),then:(yes,no)=>Promise.resolve({data:rows,error}).then(yes,no)};return q;
 }}};
}
test('dated upload summaries preserve filenames, original timestamps and explicit incomplete legacy status',()=>{
 const current=summaries.summarizeGencouvImport(run());assert.equal(current.filename,'synthetic.csv');assert.equal(current.uploaded_at,'2026-11-28T18:49:41.000Z');assert.equal(current.existing_contacts,2);assert.equal(current.available,true);assert.equal(current.contact_ids,undefined);
 assert.equal(summaries.summarizeGencouvImport(run({metadata:{filename:'old.csv',result:{imported:2,already_saved:0}}})).available,true);
 assert.equal(summaries.summarizeGencouvImport(run({metadata:{filename:'incomplete.csv',result:{imported:1,already_saved:1}}})).available,false);
 assert.match(summaries.gencouvUploadLabel(current),/synthetic.csv.*2 contacts/);
});
test('new upload resolution returns only its recorded members under the authenticated tenant',async()=>{
 const f=fixture({gencouv_sync_runs:[run()]});const result=await resolver.resolveGencouvImportAudience(f.db,org,batch);assert.deepEqual([...result.ids],[first,second]);assert.deepEqual(f.reads,['gencouv_sync_runs']);
 for(const [key,value] of [['organization_id',org],['id',batch],['source','dashboard'],['metadata->>import_kind','document_import']])assert.ok(f.filters.some(([table,k,v])=>table==='gencouv_sync_runs'&&k===key&&v===value));
});
test('legacy all-new upload uses exact original attribution and incomplete history never broadens to all CRM',async()=>{
 const legacy=run({records_written:2,metadata:{import_kind:'document_import',filename:'legacy.csv',result:{imported:2,already_saved:0}}});
 const f=fixture({gencouv_sync_runs:[legacy],crm_customers:[{id:first,organization_id:org,metadata:{import_batch_id:batch}},{id:second,organization_id:org,metadata:{import_batch_id:batch}},{id:outside,organization_id:org,metadata:{import_batch_id:'another'}}]});
 assert.deepEqual([...(await resolver.resolveGencouvImportAudience(f.db,org,batch)).ids],[first,second]);assert.ok(f.filters.some(([table,key,value])=>table==='crm_customers'&&key==='metadata->>import_batch_id'&&value===batch));
 const incomplete=fixture({gencouv_sync_runs:[run({metadata:{import_kind:'document_import',result:{imported:1,already_saved:1}}})]});await assert.rejects(()=>resolver.resolveGencouvImportAudience(incomplete.db,org,batch),/incomplete membership/);assert.deepEqual(incomplete.reads,['gencouv_sync_runs']);
});
test('foreign, malformed and duplicate upload identities are rejected before audience selection',async()=>{
 const foreign=fixture({gencouv_sync_runs:[run({organization_id:other})]});await assert.rejects(()=>resolver.resolveGencouvImportAudience(foreign.db,org,batch),error=>error.status===404);
 for(const ids of [[first,first],['not-a-uuid',second],[first],Array(501).fill(first)]){const f=fixture({gencouv_sync_runs:[run({metadata:{import_kind:'document_import',contact_ids:ids}})]});await assert.rejects(()=>resolver.resolveGencouvImportAudience(f.db,org,batch),/membership needs review/);}
 await assert.rejects(()=>resolver.resolveGencouvImportAudience(foreign.db,org,'invalid'),/valid uploaded list/);
});
function audience(db,scope=org){return load('app/api/dashboard/gencouv/campaign-audience/route.ts',{
 'next/server':{NextResponse:{json:(body,{status=200}={})=>({body,status})}},'@/lib/admin-auth':{getAdminSession:async()=>({})},'@/lib/admin-organization-scope':{requireAdminSystemScope:async()=>({organizationId:scope,status:'active'})},'@/lib/supabase/admin':{createAdminClient:()=>db},'@/lib/gencouv-email-policy':load('lib/gencouv-email-policy.ts'),'@/lib/gencouv-admin':constants,'@/lib/gencouv-import-audience':resolver
},'',{Set});}
test('uploaded audience excludes unrelated CRM contacts, unknown consent and suppression',async()=>{
 const permission={marketing_consent:'granted',consent_source:'Synthetic opt-in',consent_recorded_at:'2026-11-01T00:00:00Z'};
 const f=fixture({gencouv_sync_runs:[run()],crm_customers:[{id:first,organization_id:org,email:'first@example.test',metadata:permission,status:'active'},{id:second,organization_id:org,email:'second@example.test',metadata:{},status:'active'},{id:outside,organization_id:org,email:'outside@example.test',metadata:permission,status:'active'}],gencouv_suppression_list:[{organization_id:org,normalized_email:'first@example.test'}]});
 const result=await audience(f.db).GET({nextUrl:new URL('https://example.test/api?import_batch_id='+batch)});assert.equal(result.status,200);assert.equal(result.body.total,2);assert.equal(result.body.eligible,0);assert.equal(result.body.unverified,1);assert.equal(result.body.suppressed,1);assert.equal(result.body.contacts.some(c=>c.id===outside),false);assert.equal(result.body.upload.id,batch);
});
test('upload and category filters intersect without exposing another tenant or bypassing prior reservations',async()=>{
 const campaign='eeeeeeee-1111-4111-8111-111111111111',category='ffffffff-1111-4111-8111-111111111111';
 const f=fixture({gencouv_sync_runs:[run()],gencouv_bulk_campaigns:[{id:campaign,organization_id:org}],gencouv_email_messages:[{organization_id:org,bulk_campaign_id:campaign,recipient_email:'first@example.test',status:'unknown'}],crm_lead_categories:[{id:category,organization_id:org}],crm_customer_category_assignments:[{organization_id:org,category_id:category,customer_id:first},{organization_id:org,category_id:category,customer_id:outside}],crm_customers:[{id:first,organization_id:org,email:'first@example.test',metadata:{},status:'active'},{id:second,organization_id:org,email:'second@example.test',metadata:{}},{id:outside,organization_id:other,email:'other@example.test',metadata:{}}]});
 const result=await audience(f.db).GET({nextUrl:new URL(`https://example.test/api?import_batch_id=${batch}&campaign_id=${campaign}&category_id=${category}`)});assert.equal(result.status,200);assert.equal(result.body.total,1);assert.equal(result.body.reserved,1);assert.equal(result.body.contacts[0].eligible,false);
 const rejected=await audience(f.db).GET({nextUrl:new URL('https://example.test/api?import_batch_id='+other)});assert.equal(rejected.status,404);
});
test('history-only API returns dated summaries without loading CRM or exposing stored member IDs',async()=>{
 const f=fixture({gencouv_sync_runs:[run()]});const api=load('app/api/dashboard/gencouv/contact-import/route.ts',{'next/server':{NextResponse:{json:(body,{status=200}={})=>({body,status})}},'node:crypto':require('node:crypto'),'@/lib/gencouv-admin':{...constants,requireGencouvAdmin:async()=>({db:f.db,organizationId:org})},'@/lib/gencouv-contact-import':{},'@/lib/gencouv-imports':summaries},'',{URL});
 const result=await api.GET(new Request('https://example.test/api?view=imports'));assert.equal(result.status,200);assert.deepEqual(f.reads,['gencouv_sync_runs']);assert.equal(result.body.history[0].uploaded_at,'2026-11-28T18:49:41.000Z');assert.equal(result.body.history[0].metadata,undefined);assert.equal(result.body.contacts.length,0);
});
