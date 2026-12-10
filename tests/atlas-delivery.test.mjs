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
 for(const name of ['20261210180000_gencouv_atlas_acquisition.sql','20261210190000_gencouv_atlas_delivery.sql']) await db.exec(readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
 const enqueue=(id,consent,stage)=>db.query('select public.gencouv_atlas_enqueue(42,\'Test\',\'tiktok_a\',$1,$2,null,$3,\'{"text":"hello"}\'::jsonb) as queued',[id,consent,stage]);
 assert.equal((await enqueue(1,true,'account_reported')).rows[0].queued,true);
 assert.equal((await enqueue(1,false,'new')).rows[0].queued,false);
 assert.equal((await db.query('select * from public.gencouv_atlas_claim(1)')).rows.length,1);
 assert.equal((await db.query('select * from public.gencouv_atlas_claim(1)')).rows.length,0);
 assert.equal((await enqueue(2,false,null)).rows[0].queued,true);
 assert.equal((await db.query('select consent,stage from public.gencouv_atlas_subscribers')).rows[0].consent,false);
 assert.equal((await db.query("select has_table_privilege('anon','public.gencouv_atlas_outbox','SELECT') as allowed")).rows[0].allowed,false);
 }finally{await db.close();}
});
