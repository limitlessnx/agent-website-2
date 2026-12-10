import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {followupText} from '../lib/atlas/followup-text.mjs';

test('follow-ups are consent-versioned, frequency limited and rechecked before sending',async()=>{
 const db=new PGlite();
 try {
  await db.exec('create role anon; create role authenticated; create role service_role;');
  for(const file of ['20261210181057_gencouv_atlas_acquisition.sql','20261210190000_gencouv_atlas_delivery.sql','20261210200000_gencouv_atlas_consent_order.sql','20261210203015_gencouv_atlas_followups.sql']) await db.exec(readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
  await db.exec("insert into public.gencouv_atlas_subscribers(chat_id,first_name,last_update_id,consent,consent_update_id,consent_updated_at,stage) values (1,'Test',5,true,5,now()-interval '8 days','new'),(2,'Converted',6,true,6,now()-interval '8 days','connected_reported'),(3,'No consent',7,false,7,now()-interval '8 days','new')");
  await db.exec("insert into public.gencouv_atlas_subscribers(chat_id,first_name,last_update_id,consent,consent_update_id,consent_updated_at,telegram_blocked_at) values (4,'Blocked',8,true,8,now()-interval '8 days',now())");
  assert.equal((await db.query('select public.gencouv_atlas_schedule_followups() as n')).rows[0].n,3);
  assert.equal((await db.query('select public.gencouv_atlas_schedule_followups() as n')).rows[0].n,0);
  const first=(await db.query('select * from public.gencouv_atlas_claim_followup()')).rows[0];
  assert.equal(first.kind,'day1');
  assert.equal((await db.query('select * from public.gencouv_atlas_authorize_followup($1)',[first.id])).rows[0].authorized,true);
  await db.query("update public.gencouv_atlas_followups set state='sent' where id=$1",[first.id]);
  assert.equal((await db.query('select * from public.gencouv_atlas_claim_followup()')).rows.length,0);
  await db.exec("update public.gencouv_atlas_subscribers set last_marketing_at=now()-interval '25 hours' where chat_id=1");
  const second=(await db.query('select * from public.gencouv_atlas_claim_followup()')).rows[0];
  await db.exec("update public.gencouv_atlas_subscribers set followup_preference='performance_only',preference_update_id=8 where chat_id=1");
  assert.equal((await db.query('select * from public.gencouv_atlas_authorize_followup($1)',[second.id])).rows[0].authorized,false);
  await db.exec("update public.gencouv_atlas_subscribers set followup_preference='standard',consent=false,consent_update_id=9 where chat_id=1");
  assert.equal((await db.query('select * from public.gencouv_atlas_authorize_followup($1)',[second.id])).rows[0].authorized,false);
  assert.equal((await db.query("select has_function_privilege('anon','public.gencouv_atlas_authorize_followup(bigint)','EXECUTE') as ok")).rows[0].ok,false);
 } finally {await db.close();}
});

test('follow-up copy includes opt-out and avoids invented performance',()=>{
 assert.match(followupText('day1','new','ironclad'),/higher risk/);
 assert.match(followupText('day3','new',null),/lose some or all/);
 assert.match(followupText('day1','new',null,'member'),/being part of the community/);
 assert.match(followupText('day1','new',null,'not_member'),/join the Gencouv community/);
 assert.doesNotMatch(followupText('day1','new',null,'unknown'),/being part of the community/);
 for(const kind of ['day1','day3','day7']) assert.match(followupText(kind,'new',null),/\/stop/);
});
