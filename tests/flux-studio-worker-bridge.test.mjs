import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
test('worker claim, lease, expiry and quarantined receipt lifecycle',async()=>{
 const db=new PGlite();
 const org='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002';
 try{
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create table organizations(id uuid primary key,status text);create table organization_memberships(id uuid primary key,organization_id uuid,user_id uuid,status text);create table roles(id uuid primary key,organization_id uuid,slug text);create table membership_roles(membership_id uuid,role_id uuid);grant select on organizations,organization_memberships,roles,membership_roles to service_role;");
 for(const file of ['schema-proposal','control-plane-proposal','worker-bridge-proposal'])await db.exec(readFileSync('docs/flux-studio/'+file+'.sql','utf8'));
 await db.query("insert into organizations values($1,'active'),($2,'active')",[org,other]);
 await db.query("insert into flux_studio_workspaces(organization_id,channel_name,enabled,drive_folder_id) values($1,'A',true,'folderA'),($2,'B',true,'folderB')",[org,other]);
 const ids=[];
 for(let i=0;i<2;i++){const external='2026-12-07-0'+(i+1);ids.push((await db.query("insert into flux_studio_productions(organization_id,external_id,title,series,release_date,duration_seconds,status) values($1,$2,$2,'3AM',$3,3600,'queued') returning id",[org,external,'2026-12-0'+(7+i)])).rows[0].id);}
 await db.query("insert into flux_studio_weeks(organization_id,week_start,manifest) values($1,'2026-12-07',$2::jsonb)",[org,JSON.stringify({videos:[{video_id:'2026-12-07-01'},{video_id:'2026-12-07-02'}]})]);
 const claim=async(o)=>(await db.query('select flux_studio_worker_claim($1) result',[o])).rows[0].result;
 assert.equal((await claim(org)).status,'disabled');
 await db.query("update flux_studio_workspaces set worker_enabled=true where organization_id=$1",[org]);
 const job=await claim(org);assert.equal(job.status,'claimed');assert.equal(job.production_id,ids[0]);assert.equal(job.publish,false);assert.equal((await claim(org)).status,'busy');
 const report=async(o,p,l,a,n=null,r=null)=>(await db.query('select flux_studio_worker_report($1,$2,$3,$4,$5,$6::jsonb) result',[o,p,l,a,n,r===null?null:JSON.stringify(r)])).rows[0].result;
 await assert.rejects(report(other,job.production_id,job.lease_id,'heartbeat',1),/disabled|lease/);
 assert.equal((await report(org,job.production_id,job.lease_id,'heartbeat',20)).progress,20);
 await assert.rejects(report(org,job.production_id,job.lease_id,'heartbeat',10),/progress/);
 const receipt={folder_id:'folderA',seconds:3600,publish:false,technical_pass:true,assets:['audio','master','thumbnail','background','motion','video','metadata','quality'].map((kind,i)=>({kind,drive_file_id:'file'+i,sha256:'a'.repeat(64),size_bytes:100}))};
 await assert.rejects(report(org,job.production_id,job.lease_id,'submit',null,{...receipt,assets:[]}),/Complete/);
 await assert.rejects(report(org,job.production_id,job.lease_id,'submit',null,{...receipt,folder_id:'folderB'}),/receipt/);
 assert.deepEqual(await report(org,job.production_id,job.lease_id,'submit',null,receipt),{status:'review',verification:'pending'});
 assert.deepEqual(await report(org,job.production_id,job.lease_id,'submit',null,receipt),{status:'review',verification:'pending'});
 assert.equal((await db.query('select count(*)::int n from flux_studio_assets')).rows[0].n,0);
 const next=await claim(org);assert.equal(next.production_id,ids[1]);await db.query("update flux_studio_worker_runs set expires_at=now()-interval '1 second' where production_id=$1",[next.production_id]);
 await assert.rejects(report(org,next.production_id,next.lease_id,'heartbeat',1),/expired/);assert.equal((await claim(org)).status,'idle');
 assert.equal((await db.query("select status from flux_studio_productions where id=$1",[next.production_id])).rows[0].status,'held');
 for(const role of ['anon','authenticated'])assert.equal((await db.query("select has_function_privilege($1,'public.flux_studio_worker_claim(uuid)','EXECUTE') allowed",[role])).rows[0].allowed,false);
 }finally{await db.close();}
});
