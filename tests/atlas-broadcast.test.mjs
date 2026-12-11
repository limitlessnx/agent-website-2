import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {parseBroadcastUpdate} from '../lib/atlas/broadcast-input.mjs';

test('reports and approvals require the configured numeric Telegram identities',()=>{
 const post={update_id:1,message:{chat:{id:-100,type:'supergroup'},from:{id:123},text:'#atlas_performance\nLoss: -5%'}};
 assert.equal(parseBroadcastUpdate(post,123,-100).kind,'capture');
 assert.equal(parseBroadcastUpdate({...post,message:{...post.message,from:{id:456,username:'admin'}}},123,-100),null);
 assert.equal(parseBroadcastUpdate(post,123,-200),null);
 const callback={update_id:2,callback_query:{id:'q',from:{id:123},message:{chat:{id:123,type:'private'}},data:'atlas:approve:9:2'}};
 assert.equal(parseBroadcastUpdate(callback,123,-100).action,'approve');
 assert.equal(parseBroadcastUpdate({...callback,callback_query:{...callback.callback_query,from:{id:999,username:'admin'}}},123,-100),null);
 assert.equal(parseBroadcastUpdate({...post,message:{...post.message,media_group_id:'album'}},123,-100).kind,'rejected');
});

test('approval is versioned, deduplicated, audited and checked again after cancellation or opt-out',async()=>{
 const db=new PGlite();
 try {
  await db.exec('create role anon; create role authenticated; create role service_role;');
  for(const file of ['20261210181057_gencouv_atlas_acquisition.sql','20261210190000_gencouv_atlas_delivery.sql','20261210200000_gencouv_atlas_consent_order.sql','20261210203015_gencouv_atlas_followups.sql','20261210203431_gencouv_atlas_broadcasts.sql']) await db.exec(readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
  await db.exec("insert into public.gencouv_atlas_subscribers(chat_id,last_update_id,consent,consent_update_id,consent_updated_at) values (1,1,true,1,now()),(2,2,false,2,now())");
  const capture=async id=>(await db.query("select public.gencouv_atlas_capture_report($1,-100,123,'#atlas_performance loss -5%',null,null) as ok",[id])).rows[0].ok;
  const control=async(id,v,action,note=null)=>(await db.query('select public.gencouv_atlas_report_control($1,$2,123,$3,$4,null) as ok',[id,v,action,note])).rows[0].ok;
  assert.equal(await capture(10),true);assert.equal(await capture(10),false);
  assert.equal(await control(1,1,'approve'),false);
  await db.exec("update public.gencouv_atlas_reports set preview_state='sent' where id=1");
  assert.equal(await control(1,1,'edit','Please review'),true);
  assert.equal(await control(1,1,'approve'),false);
  await db.exec("update public.gencouv_atlas_reports set preview_state='sent' where id=1");
  assert.equal(await control(1,2,'approve'),true);assert.equal(await control(1,2,'approve'),false);
  assert.equal((await db.query('select count(*)::int as n from public.gencouv_atlas_broadcast_deliveries')).rows[0].n,1);
  const delivery=(await db.query('select * from public.gencouv_atlas_claim_broadcast()')).rows[0];
  assert.equal(await control(1,2,'cancel'),true);
  assert.equal((await db.query('select * from public.gencouv_atlas_authorize_broadcast($1)',[delivery.id])).rows[0].authorized,false);
  assert.equal(await capture(11),true);
  const secondReport=(await db.query('select id from public.gencouv_atlas_reports where source_update_id=11')).rows[0].id;
  await db.query("update public.gencouv_atlas_reports set preview_state='sent' where id=$1",[secondReport]);
  assert.equal(await control(secondReport,1,'approve'),true);
  const second=(await db.query('select * from public.gencouv_atlas_claim_broadcast()')).rows[0];
  await db.exec('update public.gencouv_atlas_subscribers set consent=false,consent_update_id=3 where chat_id=1');
  assert.equal((await db.query('select * from public.gencouv_atlas_authorize_broadcast($1)',[second.id])).rows[0].authorized,false);
  await db.query("update public.gencouv_atlas_broadcast_deliveries set state='pending' where id in ($1,$2)",[delivery.id,second.id]);
  await db.query('select public.gencouv_atlas_reconcile_broadcasts()');
  const totals=(await db.query('select public.gencouv_atlas_broadcast_summary($1) as totals',[secondReport])).rows[0].totals;
  assert.equal(totals.recipients,1);assert.equal(totals.skipped,1);assert.equal(totals.accepted,0);
  assert.ok((await db.query('select * from public.gencouv_atlas_claim_broadcast_summary()')).rows.length);
  assert.equal((await db.query('select original_text from public.gencouv_atlas_reports where id=1')).rows[0].original_text,'#atlas_performance loss -5%');
  assert.equal((await db.query("select has_function_privilege('anon','public.gencouv_atlas_report_control(bigint,integer,bigint,text,text,timestamptz)','EXECUTE') as ok")).rows[0].ok,false);
 } finally {await db.close();}
});
