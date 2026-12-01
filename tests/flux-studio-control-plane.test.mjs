import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
test('atomic imports and tenant-scoped production requests',async()=>{
 const db=new PGlite();
 const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',owner='20000000-0000-4000-8000-000000000001',manager='20000000-0000-4000-8000-000000000002';
 try {
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create table organizations(id uuid primary key,status text);create table organization_memberships(id uuid primary key,organization_id uuid,user_id uuid,status text);create table roles(id uuid primary key,organization_id uuid,slug text);create table membership_roles(membership_id uuid,role_id uuid);");
 await db.exec(readFileSync('docs/flux-studio/schema-proposal.sql','utf8'));await db.exec(readFileSync('docs/flux-studio/control-plane-proposal.sql','utf8'));
 await db.query("insert into organizations values($1,'active'),($2,'active')",[a,b]);
 await db.query("insert into flux_studio_workspaces(organization_id,channel_name,enabled) values($1,'A',true),($2,'B',true)",[a,b]);
 await db.query("insert into organization_memberships values($1,$2,$1,'active'),($3,$2,$3,'active')",[owner,a,manager]);
 await db.query("insert into roles values($1,$2,'owner'),($3,$2,'manager')",[owner,a,manager]);
 await db.query("insert into membership_roles values($1,$1),($2,$2)",[owner,manager]);
 const week='2026-12-07',angles=['task','atmosphere','identity','task','atmosphere','task','identity'];
 const manifest={week,videos:angles.map((angle,i)=>({video_id:week+'-0'+(i+1),publish_date:'2026-12-'+String(7+i).padStart(2,'0'),title:'Track '+i,angle,series:['LOCKED IN','3AM','CEO MODE','FOCUS MODE','3AM','FLOW STATE','FOCUS MODE'][i],collection:'tokyo',variant:'atmospheric',duration:3600,publish:false}))};
 const imp=(org,actor,p=manifest)=>db.query('select flux_studio_import_week($1,$2,$3::jsonb) result',[org,actor,JSON.stringify(p)]);
 await assert.rejects(imp(b,owner),/denied/);await assert.rejects(imp(a,manager),/denied/);
 await assert.rejects(imp(a,owner,{...manifest,videos:manifest.videos.slice(1)}),/Seven/);
 for(const retired of ['DEADLINE MODE','MIDNIGHT BUILDER','3AM']){
  const invalid=structuredClone(manifest);invalid.videos[0].series=retired;await assert.rejects(imp(a,owner,invalid),/Invalid video/);
 }
 assert.equal((await imp(a,owner)).rows[0].result.status,'imported');assert.equal((await imp(a,owner)).rows[0].result.status,'unchanged');
 const changed=structuredClone(manifest);changed.videos[0].title='Changed';await assert.rejects(imp(a,owner,changed),/different/);
 const rows=(await db.query('select id,status from flux_studio_productions')).rows;assert.equal(rows.length,7);assert.ok(rows.every(r=>r.status==='planned'));
 const action=(org,actor,id,value)=>db.query('select flux_studio_request_state($1,$2,$3,$4) result',[org,actor,id,value]);
 await assert.rejects(action(b,owner,rows[0].id,'request'),/denied/);
 await assert.rejects(action(a,manager,rows[0].id,'request'),/denied/);
 await assert.rejects(action(a,owner,rows[0].id,'approve'),/Invalid/);
 assert.deepEqual((await action(a,owner,rows[0].id,'request')).rows[0].result,{status:'queued',dispatch:false});
 await assert.rejects(action(a,owner,rows[0].id,'request'),/Invalid/);
 assert.equal((await action(a,owner,rows[0].id,'hold')).rows[0].result.status,'held');
 assert.equal((await db.query('select count(*)::int n from flux_studio_events')).rows[0].n,3);
 for(const role of ['anon','authenticated']){
 assert.equal((await db.query("select has_function_privilege($1,'public.flux_studio_import_week(uuid,uuid,jsonb)','EXECUTE') allowed",[role])).rows[0].allowed,false);
 assert.equal((await db.query("select has_table_privilege($1,'public.flux_studio_events','INSERT') allowed",[role])).rows[0].allowed,false);
 }
 }finally{await db.close();}
});
