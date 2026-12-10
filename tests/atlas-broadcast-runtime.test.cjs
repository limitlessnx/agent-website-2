const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const load=require('./helpers/load-typescript.cjs');

test('preview contains source results and versioned controls',async()=>{
 let payload,patch;
 const api=load(path.resolve('lib/atlas/broadcast-delivery.ts'),{'@/lib/supabase-server-rest':{supabaseRest:async(url,options)=>{
  if(url==='rpc/gencouv_atlas_claim_report_preview')return [{id:8,version:3,original_text:'Loss -5%',commentary:'Please review',media_type:'photo',media_file_id:'synthetic',scheduled_at:'2026-12-11T00:00:00Z'}];
  patch={url,data:JSON.parse(options.body)};return [];
 }}},'',{AbortSignal,fetch:async(url,options)=>{payload={url,body:JSON.parse(options.body)};return {ok:true,json:async()=>({ok:true})};}});
 assert.equal(await api.deliverAtlasReportPreview('synthetic','123'),true);
 assert.match(payload.url,/sendPhoto$/);assert.match(payload.body.caption,/Loss -5%/);assert.match(payload.body.caption,/capital loss/i);
 assert.equal(payload.body.reply_markup.inline_keyboard[0][0].callback_data,'atlas:approve:8:3');
 assert.match(patch.url,/version=eq.3/);assert.equal(patch.data.preview_state,'sent');
});

test('broadcast does not reach Telegram after consent or approval fails authorization',async()=>{
 let fetches=0,patch;
 const api=load(path.resolve('lib/atlas/broadcast-delivery.ts'),{'@/lib/supabase-server-rest':{supabaseRest:async(url,options)=>{
  if(url==='rpc/gencouv_atlas_claim_broadcast')return [{id:1,chat_id:42,attempts:1}];
  if(url==='rpc/gencouv_atlas_authorize_broadcast')return [{authorized:false}];
  patch=JSON.parse(options.body);return [];
 }}},'',{AbortSignal,fetch:async()=>{fetches++;}});
 assert.equal(await api.deliverAtlasBroadcast('synthetic'),true);assert.equal(fetches,0);assert.equal(patch.state,'pending');
});
