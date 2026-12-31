import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {PGlite} from '@electric-sql/pglite';
import * as conversation from '../lib/atlas/conversation.mjs';
import * as broadcastInput from '../lib/atlas/broadcast-input.mjs';
const require=createRequire(import.meta.url),load=require('./helpers/load-typescript.cjs');

test('webhook customer journey persists attribution, consent and reported milestones without duplicate delivery',async()=>{
 const keys=['GENCOUV_ATLAS_ENABLED','GENCOUV_ATLAS_MODE','GENCOUV_ATLAS_WEBHOOK_SECRET','GENCOUV_ATLAS_BOT_TOKEN','GENCOUV_ATLAS_AI_ENABLED','GENCOUV_ATLAS_EDITABLE_GUIDES_ENABLED','GENCOUV_ATLAS_COMMUNITY_CHAT_ID'];
 const previous=keys.map(key=>process.env[key]);const db=new PGlite(),messages=[];
 try {
  Object.assign(process.env,{GENCOUV_ATLAS_ENABLED:'true',GENCOUV_ATLAS_MODE:'live',GENCOUV_ATLAS_WEBHOOK_SECRET:'synthetic-secret',GENCOUV_ATLAS_BOT_TOKEN:'synthetic-token',GENCOUV_ATLAS_AI_ENABLED:'false',GENCOUV_ATLAS_EDITABLE_GUIDES_ENABLED:'false',GENCOUV_ATLAS_COMMUNITY_CHAT_ID:''});
  await db.exec('create role anon;create role authenticated;create role service_role;');
  for(const file of ['20261210181057_gencouv_atlas_acquisition.sql','20261210190000_gencouv_atlas_delivery.sql','20261210200000_gencouv_atlas_consent_order.sql'])await db.exec(readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
  const supabaseRest=async(url,options)=>{
   if(url.startsWith('gencouv_atlas_subscribers?'))return (await db.query('select stage,interest from public.gencouv_atlas_subscribers where chat_id=42')).rows;
   if(url==='rpc/gencouv_atlas_enqueue'){
    const p=JSON.parse(options.body);
    return (await db.query('select public.gencouv_atlas_enqueue($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12) as queued',[p.p_chat_id,p.p_name,p.p_source,p.p_update_id,p.p_consent,p.p_interest,p.p_stage,JSON.stringify(p.p_payload),p.p_event,p.p_username,p.p_action,p.p_preference])).rows[0].queued;
   }
   throw Error('Unexpected database request: '+url);
  };
  const deliverAtlas=async(_token,id)=>{
   const row=(await db.query('select * from public.gencouv_atlas_claim($1)',[id])).rows[0];
   if(!row)return false;messages.push(row.payload.text);
   await db.query("update public.gencouv_atlas_outbox set state='sent',sent_at=now() where update_id=$1",[id]);return true;
  };
  const route=load(new URL('../app/api/gencouv/atlas/webhook/route.ts',import.meta.url).pathname,{
   '@/lib/supabase-server-rest':{supabaseRest},'@/lib/atlas/conversation.mjs':conversation,'@/lib/atlas/delivery':{deliverAtlas},
   '@/lib/atlas/broadcast-input':{handleAtlasBroadcastUpdate:async()=>false},'@/lib/atlas/membership.mjs':{parseMembershipUpdate:()=>null},
   '@/lib/atlas/ai-routing':{classifyAtlasQuestion:async()=>null},'@/lib/atlas/guide-validation.mjs':{guideSteps:[],validateAtlasGuide:()=>false},
  },'',{Request,Response});
  const send=async(id,text)=>route.POST(new Request('https://example.test/api',{method:'POST',headers:{'x-telegram-bot-api-secret-token':'synthetic-secret'},body:JSON.stringify({update_id:id,message:{chat:{id:42,type:'private'},from:{id:42,first_name:'Synthetic',username:'synthetic'},text}})}));
  for(const [id,text] of [[1,'/start tiktok_creative_a'],[2,'subscribe'],[3,'onboarding'],[4,'account'],[5,'funding'],[6,'connect'],[7,'connected'],[8,'/stop']])assert.equal((await send(id,text)).status,200);
  assert.equal((await send(6,'connect')).status,200);assert.equal(messages.length,8);
  const subscriber=(await db.query('select source,consent,stage,telegram_username from public.gencouv_atlas_subscribers where chat_id=42')).rows[0];
  assert.equal(subscriber.source,'tiktok_creative_a');assert.equal(subscriber.telegram_username,'synthetic');assert.equal(subscriber.consent,false);assert.equal(subscriber.stage,'connected_reported');
  assert.equal((await db.query('select count(*)::int as n from public.gencouv_atlas_admin_notifications')).rows[0].n,3);
  assert.match(messages[6],/self-reported, not broker verified/);
 } finally {keys.forEach((key,i)=>{if(previous[i]===undefined)delete process.env[key];else process.env[key]=previous[i];});await db.close();}
});

test('report intake and numeric-admin approval remain versioned and replay safe through the API handler',async()=>{
 const keys=['GENCOUV_ATLAS_BROADCASTS_ENABLED','GENCOUV_ATLAS_ADMIN_CHAT_ID','GENCOUV_ATLAS_REPORT_SOURCE_CHAT_ID'];
 const previous=keys.map(key=>process.env[key]);const db=new PGlite();
 try {
  Object.assign(process.env,{GENCOUV_ATLAS_BROADCASTS_ENABLED:'true',GENCOUV_ATLAS_ADMIN_CHAT_ID:'123',GENCOUV_ATLAS_REPORT_SOURCE_CHAT_ID:'-100'});
  await db.exec('create role anon;create role authenticated;create role service_role;');
  for(const file of ['20261210181057_gencouv_atlas_acquisition.sql','20261210190000_gencouv_atlas_delivery.sql','20261210200000_gencouv_atlas_consent_order.sql','20261210203015_gencouv_atlas_followups.sql','20261210203431_gencouv_atlas_broadcasts.sql'])await db.exec(readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
  await db.exec("insert into public.gencouv_atlas_subscribers(chat_id,last_update_id,consent,consent_update_id,consent_updated_at) values(42,1,true,1,now())");
  const supabaseRest=async(url,options)=>{
   const p=JSON.parse(options.body);
   if(url==='rpc/gencouv_atlas_capture_report')return (await db.query('select public.gencouv_atlas_capture_report($1,$2,$3,$4,$5,$6) as ok',[p.p_update_id,p.p_source_chat,p.p_actor,p.p_text,p.p_media_type,p.p_media_file_id])).rows[0].ok;
   if(url==='rpc/gencouv_atlas_report_control')return (await db.query('select public.gencouv_atlas_report_control($1,$2,$3,$4,$5,$6) as ok',[p.p_id,p.p_version,p.p_actor,p.p_action,p.p_commentary,p.p_scheduled_at])).rows[0].ok;
   throw Error('Unexpected database request: '+url);
  };
  const api=load(new URL('../lib/atlas/broadcast-input.ts',import.meta.url).pathname,{'@/lib/supabase-server-rest':{supabaseRest},'@/lib/atlas/broadcast-input.mjs':broadcastInput,'@/lib/atlas/broadcast-delivery':{deliverAtlasCampaignPreview:async()=>true}},'',{AbortSignal,fetch:async()=>({ok:true})});
  const post={update_id:10,message:{chat:{id:-100,type:'supergroup'},from:{id:123},text:'#atlas_performance\nLoss -5%'}};
  assert.equal(await api.handleAtlasBroadcastUpdate(post,'synthetic-token'),true);assert.equal(await api.handleAtlasBroadcastUpdate(post,'synthetic-token'),true);
  assert.equal((await db.query('select count(*)::int as n from public.gencouv_atlas_reports')).rows[0].n,1);
  await db.exec("update public.gencouv_atlas_reports set preview_state='sent' where id=1");
  const callback={update_id:11,callback_query:{id:'synthetic',from:{id:123},message:{chat:{id:123,type:'private'}},data:'atlas:approve:1:1'}};
  assert.equal(await api.handleAtlasBroadcastUpdate(callback,'synthetic-token'),true);assert.equal(await api.handleAtlasBroadcastUpdate(callback,'synthetic-token'),true);
  assert.equal((await db.query('select count(*)::int as n from public.gencouv_atlas_broadcast_deliveries')).rows[0].n,1);
  callback.callback_query.data='atlas:cancel:1:1';await api.handleAtlasBroadcastUpdate(callback,'synthetic-token');
  assert.equal((await db.query('select state from public.gencouv_atlas_reports')).rows[0].state,'cancelled');
 } finally {keys.forEach((key,i)=>{if(previous[i]===undefined)delete process.env[key];else process.env[key]=previous[i];});await db.close();}
});
