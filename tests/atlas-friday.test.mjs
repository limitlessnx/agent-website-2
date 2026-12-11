import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('Friday recaps reuse only recent approved reports, once, and respect cancellation',async()=>{
 const db=new PGlite();
 try {
  await db.exec('create role anon;create role authenticated;create role service_role;');
  const dir=new URL('../supabase/migrations/',import.meta.url);
  for(const file of readdirSync(dir).filter(name=>name.includes('gencouv_atlas_')&&name.endsWith('.sql')).sort())await db.exec(readFileSync(new URL(file,dir),'utf8'));
  await db.exec("insert into public.gencouv_atlas_subscribers(chat_id,last_update_id,consent,consent_update_id,consent_updated_at) values(42,1,true,1,now()),(43,2,false,2,now())");
  await db.exec("select public.gencouv_atlas_capture_report(10,-100,123,'#atlas_performance loss -5%',null,null)");
  await db.exec("update public.gencouv_atlas_reports set created_at='2026-12-10T12:00:00Z',scheduled_at='2026-12-10T12:00:00Z',preview_state='sent' where id=1");
  await db.exec("select public.gencouv_atlas_report_control(1,1,123,'approve',null,null)");
  await db.exec("update public.gencouv_atlas_reports set approved_at='2026-12-10T12:00:00Z' where id=1");
  const run=async when=>(await db.query('select public.gencouv_atlas_schedule_friday_for($1::timestamptz) as ok',[when])).rows[0].ok;
  assert.equal(await run('2026-12-11T15:59:00Z'),false);
  assert.equal(await run('2026-12-11T16:00:00Z'),true);
  assert.equal(await run('2026-12-11T16:05:00Z'),false);
  assert.equal(await run('2026-12-18T16:00:00Z'),false,'A report older than seven days must not be reused');
  const recap=(await db.query('select * from public.gencouv_atlas_reports where friday_source_id=1')).rows[0];
  assert.equal(recap.original_text,'#atlas_performance loss -5%');assert.equal(recap.preview_state,'reused');
  assert.equal((await db.query('select count(*)::int as n from public.gencouv_atlas_broadcast_deliveries where report_id=$1',[recap.id])).rows[0].n,1);
  await db.exec("update public.gencouv_atlas_reports set created_at='2026-12-17T12:00:00Z',approved_at='2026-12-18T10:00:00Z',scheduled_at='2026-12-18T10:00:00Z' where id=1");
  assert.equal(await run('2026-12-18T16:00:00Z'),false,'A report already approved for Friday must not create a second campaign');
  await db.exec("update public.gencouv_atlas_broadcast_deliveries set state='sent',sent_at=now()-interval '2 days' where report_id=1");
  await db.query("update public.gencouv_atlas_reports set scheduled_at=now()-interval '1 minute',expires_at=now()+interval '1 hour' where id=$1",[recap.id]);
  const claimed=(await db.query('select * from public.gencouv_atlas_claim_broadcast()')).rows[0];assert.equal(claimed.report_id,recap.id);
  assert.equal((await db.query("select public.gencouv_atlas_report_control(1,1,123,'cancel',null,null) as ok")).rows[0].ok,true);
  assert.equal((await db.query('select state from public.gencouv_atlas_reports where id=$1',[recap.id])).rows[0].state,'cancelled');
  assert.equal((await db.query('select * from public.gencouv_atlas_authorize_broadcast($1)',[claimed.id])).rows[0].authorized,false);
  assert.equal((await db.query("select count(*)::int as n from public.gencouv_atlas_report_audit where report_id=$1 and action='source_cancelled'",[recap.id])).rows[0].n,1);
 } finally {await db.close();}
});
