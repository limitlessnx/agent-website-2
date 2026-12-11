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

test('maximum supported media report fits a Telegram preview caption',async()=>{
 let caption;
 const api=load(path.resolve('lib/atlas/broadcast-delivery.ts'),{'@/lib/supabase-server-rest':{supabaseRest:async(url)=>url==='rpc/gencouv_atlas_claim_report_preview'?[{id:123456789012345,version:2147483647,original_text:'x'.repeat(550),commentary:'x'.repeat(100),media_type:'photo',media_file_id:'synthetic',scheduled_at:'2026-12-11T00:00:00.000000+00:00'}]:[]}},'',{AbortSignal,fetch:async(_url,options)=>{caption=JSON.parse(options.body).caption;return {ok:true,json:async()=>({ok:true})};}});
 await api.deliverAtlasReportPreview('synthetic','123');assert.ok(caption.length<=1024,`Caption length was ${caption.length}`);
});

test('Friday recap labels the source date and preserves the actual report',async()=>{
 let payload;
 const api=load(path.resolve('lib/atlas/broadcast-delivery.ts'),{'@/lib/supabase-server-rest':{supabaseRest:async(url)=>{
  if(url==='rpc/gencouv_atlas_claim_broadcast')return [{id:1,chat_id:42,attempts:1,click_token:'00000000-0000-4000-8000-000000000001'}];
  if(url==='rpc/gencouv_atlas_authorize_broadcast')return [{authorized:true,original_text:'Loss -5%',commentary:'',media_type:null,media_file_id:null,interest:'nexus',source_received_at:'2026-12-10T12:00:00Z'}];return [];
 }}},'',{AbortSignal,fetch:async(_url,options)=>{payload=JSON.parse(options.body);return {ok:true,json:async()=>({ok:true})};}});
 await api.deliverAtlasBroadcast('synthetic');
 assert.match(payload.text,/Friday recap of report received 2026-12-10/);assert.match(payload.text,/Loss -5%/);assert.match(payload.text,/capital loss/i);
 assert.match(payload.reply_markup.inline_keyboard[0][0].url,/\/api\/gencouv\/atlas\/click\?token=/);
});
