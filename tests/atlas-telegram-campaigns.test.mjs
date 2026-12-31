import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {parseBroadcastUpdate} from '../lib/atlas/broadcast-input.mjs';
import {reply} from '../lib/atlas/conversation.mjs';

test('campaign commands and callbacks are restricted to the numeric private admin',()=>{
 const command={update_id:17,message:{chat:{id:123,type:'private'},from:{id:123},text:'/campaign Hello\nSecond line'}};
 const parsed=parseBroadcastUpdate(command,123,null);
 assert.equal(parsed.kind,'campaign_command');assert.equal(parsed.text,'Hello\nSecond line');
 assert.equal(parseBroadcastUpdate({...command,message:{...command.message,from:{id:999,username:'admin'}}},123,null),null);
 const callback={update_id:18,callback_query:{id:'q',from:{id:123},message:{chat:{id:123,type:'private'}},data:'atlas_campaign:approve:9:2'}};
 assert.equal(parseBroadcastUpdate(callback,123,null).kind,'campaign_callback');
 assert.equal(parseBroadcastUpdate({...callback,callback_query:{...callback.callback_query,data:'atlas:approve:9:2'}},123,null).kind,'callback');
 assert.equal(parseBroadcastUpdate({...callback,callback_query:{...callback.callback_query,from:{id:999}}},123,null),null);
 const photoCommand={update_id:19,message:{chat:{id:123,type:'private'},from:{id:123},photo:[{file_id:'small-photo'},{file_id:'large-photo'}],caption:'/campaign A photo caption'}};
 const photoParsed=parseBroadcastUpdate(photoCommand,123,null);
 assert.equal(photoParsed.kind,'campaign_command');assert.equal(photoParsed.text,'A photo caption');
 assert.equal(photoParsed.mediaType,'photo');assert.equal(photoParsed.mediaId,'large-photo');
 assert.equal(parseBroadcastUpdate({...photoCommand,message:{...photoCommand.message,media_group_id:'album-1'}},123,null).kind,'campaign_rejected');
 assert.equal(parseBroadcastUpdate({...photoCommand,message:{...photoCommand.message,video:{file_id:'video-id'}}},123,null).kind,'campaign_rejected');
});

test('campaigns use the Start audience, preserve Stop, require preview approval, and stay out of Friday recaps',async()=>{
 const db=new PGlite();
 try {
  await db.exec('create role anon;create role authenticated;create role service_role;');
  const dir=new URL('../supabase/migrations/',import.meta.url);
  for(const file of readdirSync(dir).filter(name=>name.includes('gencouv_atlas_')&&name.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(file,dir),'utf8'));
  assert.equal(reply('start').changes.consent,true);
  assert.equal(reply('/stop').changes.consent,false);
  await db.exec("insert into public.gencouv_atlas_subscribers(chat_id,last_update_id,consent,consent_update_id,consent_updated_at) values(42,1,true,1,now()),(43,2,false,2,now()),(44,3,true,3,now())");
  await db.exec("update public.gencouv_atlas_subscribers set telegram_blocked_at=now() where chat_id=44");
  const campaign=(await db.query("select * from public.gencouv_atlas_capture_campaign(801,123,'A plain-text campaign')")).rows[0];
  assert.equal(Number(campaign.campaign_id),1);assert.equal(campaign.version,1);
  const photoCampaign=(await db.query("select * from public.gencouv_atlas_capture_campaign(802,123,'Photo caption','photo','telegram-photo-id')")).rows[0];
  const storedPhoto=(await db.query('select media_type,media_file_id from public.gencouv_atlas_reports where id=$1',[photoCampaign.campaign_id])).rows[0];
  assert.equal(storedPhoto.media_type,'photo');assert.equal(storedPhoto.media_file_id,'telegram-photo-id');
  assert.equal((await db.query("select count(*)::int as n from public.gencouv_atlas_capture_campaign(803,123,repeat('x',651),'photo','telegram-photo-id')")).rows[0].n,0,'photo captions are bounded for Telegram previews');
  assert.equal((await db.query("select count(*)::int as n from public.gencouv_atlas_capture_campaign(804,123,'Unsupported','video','telegram-video-id')")).rows[0].n,0,'campaigns accept photos only');
  assert.equal((await db.query("select count(*)::int as n from public.gencouv_atlas_capture_campaign(801,123,'duplicate')")).rows[0].n,0);
  assert.equal(Number((await db.query('select eligible_count from public.gencouv_atlas_campaign_audience_count()')).rows[0].eligible_count),1);
  assert.equal((await db.query('select * from public.gencouv_atlas_claim_report_preview()')).rows.length,0,'campaigns must not enter the performance preview flow');
  assert.equal((await db.query('select * from public.gencouv_atlas_claim_campaign_preview(1)')).rows.length,1);
  assert.equal((await db.query("select public.gencouv_atlas_campaign_control(1,1,123,'approve') as ok")).rows[0].ok,false,'approval requires a successfully sent preview');
  await db.exec("update public.gencouv_atlas_reports set preview_state='sent' where id=1");
  assert.equal((await db.query("select public.gencouv_atlas_report_control(1,1,123,'approve',null,null) as ok")).rows[0].ok,false,'performance controls cannot approve a campaign');
  assert.equal((await db.query("select public.gencouv_atlas_campaign_control(1,1,123,'approve') as ok")).rows[0].ok,true);
  assert.equal((await db.query("select public.gencouv_atlas_campaign_control(1,1,123,'approve') as ok")).rows[0].ok,false,'approval is one-shot');
  assert.equal((await db.query('select count(*)::int as n from public.gencouv_atlas_broadcast_deliveries')).rows[0].n,1,'opted-out and blocked users are not queued');
  assert.equal((await db.query("select public.gencouv_atlas_schedule_friday_for('2026-12-11T16:00:00Z'::timestamptz) as ok")).rows[0].ok,false,'campaign copy is never reused as a Friday performance recap');
  const delivery=(await db.query('select * from public.gencouv_atlas_claim_broadcast()')).rows[0];
  const auth=(await db.query('select * from public.gencouv_atlas_authorize_broadcast($1)',[delivery.id])).rows[0];
  assert.equal(auth.authorized,true);assert.equal(auth.broadcast_kind,'campaign');assert.equal(auth.original_text,'A plain-text campaign');
  assert.equal((await db.query("select public.gencouv_atlas_campaign_control(1,1,123,'cancel') as ok")).rows[0].ok,true);
  assert.equal((await db.query('select * from public.gencouv_atlas_authorize_broadcast($1)',[delivery.id])).rows[0].authorized,false,'cancellation invalidates a claimed delivery');
  assert.equal((await db.query("select has_function_privilege('anon','public.gencouv_atlas_campaign_control(bigint,integer,bigint,text)','EXECUTE') as ok")).rows[0].ok,false);
 } finally {await db.close();}
});
