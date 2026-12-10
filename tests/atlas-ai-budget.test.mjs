import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('AI budget is tenant-specific, idempotent, bounded and stores no prompts',async()=>{
 const db=new PGlite();
 try {
  await db.exec('create role anon; create role authenticated; create role service_role;');
  for(const file of ['20261210180000_gencouv_atlas_acquisition.sql','20261210205115_gencouv_atlas_ai_budget.sql']) await db.exec(readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
  await db.exec('insert into public.gencouv_atlas_subscribers(chat_id,last_update_id) values (42,1),(43,2)');
  const reserve=async(id,chat,limit)=>(await db.query('select public.gencouv_atlas_reserve_ai($1,$2,$3) as ok',[id,chat,limit])).rows[0].ok;
  assert.equal(await reserve(10,42,2),true);assert.equal(await reserve(10,42,2),false);
  assert.equal(await reserve(11,43,2),true);assert.equal(await reserve(12,42,2),false);
  assert.equal(await reserve(13,999,100),false);assert.equal(await reserve(14,42,501),false);
  await db.exec('select public.gencouv_atlas_finish_ai(10,true,25,4)');
  const usage=(await db.query('select public.gencouv_atlas_ai_usage_today() as usage')).rows[0].usage;
  assert.equal(usage.calls,2);assert.equal(usage.input_tokens,25);assert.equal(usage.output_tokens,4);
  for(let id=20;id<24;id++)assert.equal(await reserve(id,42,100),true);
  assert.equal(await reserve(24,42,100),false);
  assert.equal((await db.query("select has_table_privilege('anon','public.gencouv_atlas_ai_requests','SELECT') as ok")).rows[0].ok,false);
 } finally {await db.close();}
});
