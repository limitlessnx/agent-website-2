import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {reply} from '../lib/atlas/conversation.mjs';
test('self reported onboarding stages are explicit',()=>{
 assert.equal(reply('connect').changes.stage,'funded_reported');
 assert.equal(reply('connected').changes.stage,'connected_reported');
 assert.equal(reply('start').changes.stage,undefined);
});
test('enqueue is transactional, deduplicated and claims only once',async()=>{
 const db=new PGlite();
 try{
 await db.exec('create role anon; create role authenticated; create role service_role;');
 for(const name of ['20261210180000_gencouv_atlas_acquisition.sql','20261210190000_gencouv_atlas_delivery.sql','20261210200000_gencouv_atlas_consent_order.sql']) await db.exec(readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
 const enqueue=(id,consent,stage)=>db.query('select public.gencouv_atlas_enqueue(42,\'Test\',\'tiktok_a\',$1,$2,null,$3,\'{"text":"hello"}\'::jsonb) as queued',[id,consent,stage]);
 assert.equal((await enqueue(1,true,'account_reported')).rows[0].queued,true);
 assert.equal((await enqueue(1,false,'new')).rows[0].queued,false);
 assert.equal((await db.query('select * from public.gencouv_atlas_claim(1)')).rows.length,1);
 assert.equal((await db.query('select * from public.gencouv_atlas_claim(1)')).rows.length,0);
 assert.equal((await enqueue(2,false,null)).rows[0].queued,true);
 assert.equal((await db.query('select consent,stage from public.gencouv_atlas_subscribers')).rows[0].consent,false);
 assert.equal((await db.query("select has_table_privilege('anon','public.gencouv_atlas_outbox','SELECT') as allowed")).rows[0].allowed,false);
 assert.equal((await db.query("select has_table_privilege('authenticated','public.gencouv_atlas_subscribers','SELECT') as allowed")).rows[0].allowed,false);
 assert.equal((await db.query("select has_function_privilege('anon','public.gencouv_atlas_enqueue(bigint,text,text,bigint,boolean,text,text,jsonb,text,text,text,text)','EXECUTE') as allowed")).rows[0].allowed,false);
 // A delayed stop must still win over a newer unrelated interaction.
 await enqueue(10,true,null);
 await enqueue(12,null,null);
 assert.equal((await enqueue(11,false,null)).rows[0].queued,false);
 assert.equal((await db.query('select consent from public.gencouv_atlas_subscribers')).rows[0].consent,false);
 // A later explicit opt-in remains authoritative over an older stop replay.
 await enqueue(14,true,null);
 await enqueue(11,false,null);
 assert.equal((await db.query('select consent from public.gencouv_atlas_subscribers')).rows[0].consent,true);
 await enqueue(15,null,'connected_reported');
 await enqueue(16,null,'onboarding_started');
 assert.equal((await db.query('select stage from public.gencouv_atlas_subscribers')).rows[0].stage,'connected_reported');
 await enqueue(17,null,'onboarding_started');
 assert.equal((await db.query('select count(*)::int as n from public.gencouv_atlas_admin_notifications')).rows[0].n,2);
 assert.equal((await db.query('select * from public.gencouv_atlas_claim_admin_notification()')).rows.length,1);
 assert.equal((await db.query("select has_table_privilege('anon','public.gencouv_atlas_admin_notifications','SELECT') as allowed")).rows[0].allowed,false);
 const request = (id,event) => db.query('select public.gencouv_atlas_enqueue(42,\'Test\',null,$1,null,null,null,\'{"text":"hello"}\'::jsonb,$2)',[id,event]);
 await request(18,'human_requested');
 await request(18,'human_requested');
 await request(19,'human_requested');
 await request(20,'unapproved_event');
 assert.equal((await db.query("select count(*)::int as n from public.gencouv_atlas_admin_notifications where event_kind='human_requested'")).rows[0].n,2);
 assert.equal((await db.query("select public.gencouv_atlas_resolve_handover(42,'admin-test') as ok")).rows[0].ok,true);
 assert.equal((await db.query("select public.gencouv_atlas_resolve_handover(42,'admin-test') as ok")).rows[0].ok,false);
 await request(21,'human_requested');
 assert.equal((await db.query('select handover_status from public.gencouv_atlas_subscribers where chat_id=42')).rows[0].handover_status,'requested');
 for(let i=100;i<135;i++) await enqueue(i,null,null);
 assert.equal((await enqueue(135,null,null)).rows[0].queued,false);
 assert.equal((await enqueue(136,false,null)).rows[0].queued,false);
 assert.equal((await db.query('select consent from public.gencouv_atlas_subscribers where chat_id=42')).rows[0].consent,false);
 await db.exec("select public.gencouv_atlas_enqueue(77,'Test',null,200,null,null,null,'{}'::jsonb)");
 await db.exec("select public.gencouv_atlas_mark_blocked(77,now()-interval '1 second')");
 assert.equal((await db.query('select telegram_blocked_at from public.gencouv_atlas_subscribers where chat_id=77')).rows[0].telegram_blocked_at,null);
 await db.exec("select public.gencouv_atlas_mark_blocked(77,now()+interval '1 second')");
 assert.ok((await db.query('select telegram_blocked_at from public.gencouv_atlas_subscribers where chat_id=77')).rows[0].telegram_blocked_at);
 await db.exec("select public.gencouv_atlas_enqueue(77,'Test',null,201,null,null,null,'{}'::jsonb)");
 assert.equal((await db.query('select telegram_blocked_at from public.gencouv_atlas_subscribers where chat_id=77')).rows[0].telegram_blocked_at,null);
 }finally{await db.close();}
});
