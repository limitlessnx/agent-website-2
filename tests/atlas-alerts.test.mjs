import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('operational alerts are deduplicated and contain no message payload',async()=>{
 const db=new PGlite();
 try {
  await db.exec('create role anon;create role authenticated;create role service_role;');
  const dir=new URL('../supabase/migrations/',import.meta.url);
  for(const file of readdirSync(dir).filter(name=>name.includes('gencouv_atlas_')&&name.endsWith('.sql')).sort())await db.exec(readFileSync(new URL(file,dir),'utf8'));
  await db.exec("select public.gencouv_atlas_enqueue(42,'Test',null,1,null,null,null,'{\"text\":\"private content\"}'::jsonb)");
  await db.exec("update public.gencouv_atlas_outbox set state='uncertain' where update_id=1");
  assert.equal((await db.query('select public.gencouv_atlas_collect_alerts() as n')).rows[0].n,1);
  assert.equal((await db.query('select public.gencouv_atlas_collect_alerts() as n')).rows[0].n,0);
  const row=(await db.query('select * from public.gencouv_atlas_claim_alert()')).rows[0];
  assert.equal(row.queue_name,'conversation');assert.equal(row.issue,'uncertain');assert.ok(!JSON.stringify(row).includes('private content'));
  assert.equal((await db.query('select * from public.gencouv_atlas_claim_alert()')).rows.length,0);
 } finally {await db.close();}
});
