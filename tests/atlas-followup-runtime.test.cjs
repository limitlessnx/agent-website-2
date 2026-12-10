const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const load=require('./helpers/load-typescript.cjs');

for(const authorized of [false,true]) test('follow-up provider submission requires fresh consent: '+authorized,async()=>{
 let fetches=0,patch;
 const api=load(path.resolve('lib/atlas/followup-delivery.ts'),{
  '@/lib/atlas/followup-text.mjs':{followupText:()=> 'synthetic message /stop'},
  '@/lib/supabase-server-rest':{supabaseRest:async (url,options)=>{
   if(url==='rpc/gencouv_atlas_claim_followup')return [{id:1,chat_id:42,kind:'day1',attempts:1}];
   if(url==='rpc/gencouv_atlas_authorize_followup')return [{authorized,stage:'new',interest:null}];
   patch=JSON.parse(options.body);return [];
  }},
 },'',{AbortSignal,fetch:async()=>{fetches++;return {ok:true,json:async()=>({ok:true})};}});
 assert.equal(await api.deliverAtlasFollowup('synthetic'),true);
 assert.equal(fetches,authorized?1:0);
 assert.equal(patch.state,authorized?'sent':'pending');
});
