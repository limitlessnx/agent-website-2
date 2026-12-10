import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('tracked links are unique, deduplicated and separate from confirmed joins',async()=>{
 const db=new PGlite();
 try {
  await db.exec('create role anon;create role authenticated;create role service_role;');
  const dir=new URL('../supabase/migrations/',import.meta.url);
  for(const file of readdirSync(dir).filter(name=>name.includes('gencouv_atlas_')&&name.endsWith('.sql')).sort())await db.exec(readFileSync(new URL(file,dir),'utf8'));
  await db.exec("insert into public.gencouv_atlas_subscribers(chat_id,last_update_id,consent,consent_update_id,consent_updated_at) values (42,1,true,1,now())");
  await db.exec("select public.gencouv_atlas_capture_report(10,-100,123,'#atlas_performance loss -5%',null,null)");
  await db.exec("update public.gencouv_atlas_reports set preview_state='sent' where id=1");
  await db.exec("select public.gencouv_atlas_report_control(1,1,123,'approve',null,null)");
  const pending=(await db.query('select click_token from public.gencouv_atlas_broadcast_deliveries')).rows[0];
  assert.equal((await db.query('select public.gencouv_atlas_track_broadcast_click($1) as ok',[pending.click_token])).rows[0].ok,false);
  const claimed=(await db.query('select * from public.gencouv_atlas_claim_broadcast()')).rows[0];
  await db.query('select public.gencouv_atlas_track_broadcast_click($1)',[claimed.click_token]);
  await db.query('select public.gencouv_atlas_track_broadcast_click($1)',[claimed.click_token]);
  await db.exec("update public.gencouv_atlas_broadcast_deliveries set state='sent',sent_at=now()-interval '1 hour'");
  await db.exec("update public.gencouv_atlas_subscribers set community_joined_at=now() where chat_id=42");
  const totals=(await db.query('select public.gencouv_atlas_broadcast_summary(1) as data')).rows[0].data;
  assert.equal(totals.clicked_links,1);assert.equal(totals.joins_after_acceptance,1);assert.equal(totals.accepted,1);
  const metrics=(await db.query('select * from public.gencouv_atlas_recent_report_metrics()')).rows[0];
  assert.equal(Number(metrics.clicked_links),1);assert.equal(Number(metrics.joins_after_acceptance),1);
  assert.equal((await db.query("select has_function_privilege('anon','public.gencouv_atlas_track_broadcast_click(uuid)','EXECUTE') as ok")).rows[0].ok,false);
 } finally {await db.close();}
});
