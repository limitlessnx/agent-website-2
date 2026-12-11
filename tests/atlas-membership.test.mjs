import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {parseMembershipUpdate} from '../lib/atlas/membership.mjs';

test('only membership events from the configured community count',()=>{
 const update={update_id:10,chat_member:{date:Math.floor(Date.now()/1000),chat:{id:-100},old_chat_member:{status:'left'},new_chat_member:{status:'member',user:{id:42}}}};
 assert.equal(parseMembershipUpdate(update,-100).isMember,true);
 assert.equal(parseMembershipUpdate(update,-100).didJoin,true);
 assert.equal(parseMembershipUpdate({...update,chat_member:{...update.chat_member,old_chat_member:{status:'member'}}},-100).didJoin,false);
 assert.equal(parseMembershipUpdate(update,-200),null);
 assert.equal(parseMembershipUpdate({...update,chat_member:{...update.chat_member,new_chat_member:{status:'restricted',is_member:false,user:{id:42}}}},-100).isMember,false);
 assert.equal(parseMembershipUpdate({...update,chat_member:{...update.chat_member,new_chat_member:{status:'member',user:{id:42,is_bot:true}}}},-100),null);
});
test('membership updates are ordered and only affect existing Atlas subscribers',async()=>{
 const db=new PGlite();
 try {
  await db.exec('create role anon; create role authenticated; create role service_role;');
  for(const file of ['20261210181057_gencouv_atlas_acquisition.sql','20261210190000_gencouv_atlas_delivery.sql','20261210200000_gencouv_atlas_consent_order.sql','20261210204432_gencouv_atlas_membership.sql','20261210213302_gencouv_atlas_membership_event_time.sql']) await db.exec(readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
  await db.exec("insert into public.gencouv_atlas_subscribers(chat_id,last_update_id) values (42,1)");
  assert.equal((await db.query('select public.gencouv_atlas_record_membership(42,10,true,true,now()) as ok')).rows[0].ok,true);
  assert.equal((await db.query('select public.gencouv_atlas_record_membership(42,9,false,false,now()) as ok')).rows[0].ok,false);
  const row=(await db.query('select community_status,community_joined_at from public.gencouv_atlas_subscribers where chat_id=42')).rows[0];
  assert.equal(row.community_status,'member');assert.ok(row.community_joined_at);
  assert.equal((await db.query('select public.gencouv_atlas_record_membership(999,11,true,true,now()) as ok')).rows[0].ok,false);
  await db.exec("insert into public.gencouv_atlas_subscribers(chat_id,last_update_id) values(43,1)");
  await db.exec("select public.gencouv_atlas_record_membership(43,12,true,true,now()-interval '1 day')");
  assert.equal((await db.query('select community_joined_at from public.gencouv_atlas_subscribers where chat_id=43')).rows[0].community_joined_at,null);
  assert.equal((await db.query("select has_function_privilege('anon','public.gencouv_atlas_record_membership(bigint,bigint,boolean,boolean,timestamp with time zone)','EXECUTE') as ok")).rows[0].ok,false);
 } finally {await db.close();}
});
