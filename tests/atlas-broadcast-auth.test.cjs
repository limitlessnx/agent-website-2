const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),load=require('./helpers/load-typescript.cjs');

test('broadcast control accepts only configured numeric administrators and source',async()=>{
 const keys=['GENCOUV_ATLAS_BROADCASTS_ENABLED','GENCOUV_ATLAS_ADMIN_CHAT_ID','GENCOUV_ATLAS_REPORT_SOURCE_CHAT_ID'];
 const previous=keys.map(k=>process.env[k]);let calls=[];
 try {
  Object.assign(process.env,{GENCOUV_ATLAS_BROADCASTS_ENABLED:'true',GENCOUV_ATLAS_ADMIN_CHAT_ID:'123',GENCOUV_ATLAS_REPORT_SOURCE_CHAT_ID:'-100'});
  const parser=await import('../lib/atlas/broadcast-input.mjs');
  const api=load(path.resolve('lib/atlas/broadcast-input.ts'),{'@/lib/atlas/broadcast-input.mjs':parser,'@/lib/supabase-server-rest':{supabaseRest:async(url,options)=>{calls.push({url,data:JSON.parse(options.body)});return true;}}},'',{AbortSignal,fetch:async()=>({ok:true})});
  const report={update_id:7,message:{chat:{id:-100,type:'supergroup'},from:{id:456,username:'admin'},text:'#atlas_performance\nLoss -5%'}};
  assert.equal(await api.handleAtlasBroadcastUpdate(report,'synthetic'),false);assert.equal(calls.length,0);
  report.message.from.id=123;assert.equal(await api.handleAtlasBroadcastUpdate(report,'synthetic'),true);assert.equal(calls[0].url,'rpc/gencouv_atlas_capture_report');
  const callback={update_id:8,callback_query:{id:'synthetic',from:{id:456,username:'admin'},message:{chat:{id:456,type:'private'}},data:'atlas:approve:1:1'}};
  assert.equal(await api.handleAtlasBroadcastUpdate(callback,'synthetic'),false);assert.equal(calls.length,1);
  callback.callback_query.from.id=123;callback.callback_query.message.chat.id=123;
  assert.equal(await api.handleAtlasBroadcastUpdate(callback,'synthetic'),true);assert.equal(calls[1].data.p_actor,123);assert.equal(calls[1].data.p_action,'approve');
 } finally {keys.forEach((k,i)=>{if(previous[i]===undefined)delete process.env[k];else process.env[k]=previous[i];});}
});
