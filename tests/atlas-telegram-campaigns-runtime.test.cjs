const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),load=require('./helpers/load-typescript.cjs');

const report={id:44,version:1,original_text:'Campaign message',commentary:'',media_type:null,media_file_id:null,scheduled_at:'2026-12-31T13:00:00Z',broadcast_kind:'campaign'};

test('campaign preview shows eligible audience and requires an explicit approve or cancel action',async()=>{
 const calls=[],telegram=[];
 const api=load(path.resolve('lib/atlas/broadcast-delivery.ts'),{'@/lib/supabase-server-rest':{supabaseRest:async(url,options)=>{
  calls.push({url,data:options.body?JSON.parse(options.body):null});
  if(url==='rpc/gencouv_atlas_claim_campaign_preview')return [report];
  if(url==='rpc/gencouv_atlas_campaign_audience_count')return [{eligible_count:17}];
  return [];
 }}},'',{AbortSignal,fetch:async(url,options)=>{telegram.push({url,payload:JSON.parse(options.body)});return {ok:true,json:async()=>({ok:true})};}});
 assert.equal(await api.deliverAtlasCampaignPreview('token','123',44),true);
 assert.match(telegram[0].payload.text,/Eligible Atlas audience: 17/);
 assert.match(telegram[0].payload.text,/24-hour delivery cooldown/);
 assert.match(telegram[0].payload.text,/Send \/stop/);
 assert.equal(telegram[0].payload.reply_markup.inline_keyboard[0][0].callback_data,'atlas_campaign:approve:44:1');
 assert.equal(telegram[0].payload.reply_markup.inline_keyboard[1][0].callback_data,'atlas_campaign:cancel:44:1');
 assert.equal(calls.at(-1).data.preview_state,'sent');
});

test('photo campaign preview sends the image with approval controls and a Telegram-safe caption',async()=>{
 const calls=[],telegram=[],photoReport={...report,original_text:'A caption for the photo',media_type:'photo',media_file_id:'telegram-photo-id'};
 const api=load(path.resolve('lib/atlas/broadcast-delivery.ts'),{'@/lib/supabase-server-rest':{supabaseRest:async(url,options)=>{
  calls.push({url,data:options.body?JSON.parse(options.body):null});
  if(url==='rpc/gencouv_atlas_claim_campaign_preview')return [photoReport];
  if(url==='rpc/gencouv_atlas_campaign_audience_count')return [{eligible_count:17}];
  return [];
 } }},'',{AbortSignal,fetch:async(url,options)=>{telegram.push({url,payload:JSON.parse(options.body)});return {ok:true,json:async()=>({ok:true})};}});
 assert.equal(await api.deliverAtlasCampaignPreview('token','123',44),true);
 assert.match(telegram[0].url,/\/sendPhoto$/);
 assert.equal(telegram[0].payload.photo,'telegram-photo-id');
 assert.match(telegram[0].payload.caption,/A caption for the photo/);
 assert.match(telegram[0].payload.caption,/Eligible Atlas audience: 17/);
 assert.ok(telegram[0].payload.caption.length<=1024);
 assert.equal(telegram[0].payload.reply_markup.inline_keyboard[0][0].callback_data,'atlas_campaign:approve:44:1');
 assert.equal(calls.at(-1).data.preview_state,'sent');
});

test('queued campaign uses consent authorization, safety footer, tracked community link and campaign summary label',async()=>{
 const calls=[],telegram=[];
 const api=load(path.resolve('lib/atlas/broadcast-delivery.ts'),{'@/lib/supabase-server-rest':{supabaseRest:async(url,options)=>{
  calls.push({url,data:options.body?JSON.parse(options.body):null});
  if(url==='rpc/gencouv_atlas_claim_broadcast')return [{id:71,chat_id:123,attempts:1,lease_at:'2026-12-31T13:00:00Z',click_token:'8a9c'}];
  if(url==='rpc/gencouv_atlas_authorize_broadcast')return [{authorized:true,original_text:'A campaign offer',commentary:'',media_type:'photo',media_file_id:'telegram-photo-id',interest:null,source_received_at:null,broadcast_kind:'campaign'}];
  if(url==='rpc/gencouv_atlas_claim_broadcast_summary')return [report];
  if(url==='rpc/gencouv_atlas_broadcast_summary')return {recipients:1,accepted:1,failed:0,uncertain:0,skipped:0,clicked_links:0,joins_after_acceptance:0};
  return [];
 }}},'',{AbortSignal,fetch:async(url,options)=>{telegram.push({url,payload:JSON.parse(options.body)});return {ok:true,json:async()=>({ok:true})};}});
 assert.equal(await api.deliverAtlasBroadcast('token'),true);
 assert.match(telegram[0].url,/\/sendPhoto$/);
 assert.equal(telegram[0].payload.photo,'telegram-photo-id');
 assert.match(telegram[0].payload.caption,/A campaign offer/);
 assert.doesNotMatch(telegram[0].payload.caption,/Gencouv performance update/);
 assert.match(telegram[0].payload.caption,/significant or total capital loss/);
 assert.match(telegram[0].payload.caption,/Send \/stop/);
 assert.match(telegram[0].payload.reply_markup.inline_keyboard[0][0].url,/api\/gencouv\/atlas\/click\?token=8a9c/);
 assert.equal(await api.deliverAtlasBroadcastSummary('token','123'),true);
 assert.match(telegram[1].payload.text,/Campaign #44 summary/);
 assert.equal(calls.at(-1).data.summary_state,'sent');
});
