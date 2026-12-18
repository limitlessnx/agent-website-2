import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
test('studio proposal denies direct client grants and cross-tenant asset references',async()=>{
 const db=new PGlite();
 try{
 await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.organizations(id uuid primary key);");
 await db.exec(readFileSync('docs/flux-studio/schema-proposal.sql','utf8'));
 for(const table of ['flux_studio_workspaces','flux_studio_productions','flux_studio_assets']){
  for(const role of ['anon','authenticated'])for(const action of ['SELECT','INSERT','UPDATE','DELETE'])assert.equal((await db.query("select has_table_privilege($1,$2,$3) allowed",[role,'public.'+table,action])).rows[0].allowed,false);
  assert.equal((await db.query("select relrowsecurity from pg_class where oid=$1::regclass",['public.'+table])).rows[0].relrowsecurity,true);
 }
 const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002';
 await db.query('insert into organizations values($1),($2)',[a,b]);
 await db.query("insert into flux_studio_workspaces(organization_id,channel_name) values($1,'A'),($2,'B')",[a,b]);
 const p=(await db.query("insert into flux_studio_productions(organization_id,external_id,title,series,release_date,duration_seconds) values($1,'test','Track','3AM','2026-12-07',3600) returning id",[a])).rows[0].id;
 const sql="insert into flux_studio_assets(organization_id,production_id,kind,attempt,drive_file_id,sha256,size_bytes) values($1,$2,'audio',1,'file',$3,1)";
 await assert.rejects(db.query(sql,[b,p,'a'.repeat(64)]),/foreign key/);
 await db.query(sql,[a,p,'a'.repeat(64)]);
 }finally{await db.close();}
});
