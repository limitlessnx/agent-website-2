const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const load=require('./helpers/load-typescript.cjs');
const {compareChannelPerformance}=load(path.resolve('lib/flux-studio-performance.ts'));
const now=Date.parse('2026-12-04T12:00:00Z');
const item=(n,series='3AM',days=10,views=400,seconds=3600)=>({videoId:String(n).padStart(11,'a'),series,title:'Test '+n,publishedAt:new Date(now-days*86400000).toISOString(),durationSeconds:seconds,views});
test('compares only mature same-series videos of comparable age and length',()=>{
 const videos=[item(1,'3AM',10,800),item(2),item(3),item(4),item(5,'LOCKED IN'),item(6,'3AM',3),item(7,'3AM',10,199),item(8,'3AM',10,800,10800),item(9,'3AM',50)];
 const rows=compareChannelPerformance(videos,now), first=rows.find(x=>x.videoId===item(1).videoId);
 assert.equal(first.peerCount,3);assert.equal(first.relative,2);assert.equal(rows.some(x=>x.videoId===item(6).videoId),false);assert.equal(rows.some(x=>x.videoId===item(7).videoId),false);
});
test('insufficient evidence never becomes a performance conclusion',()=>{
 const rows=compareChannelPerformance([item(1),item(2),item(3)],now);
 assert.equal(rows[0].peerMedian,null);assert.equal(rows[0].relative,null);assert.equal(rows[0].peerCount,2);
});
test('filters retired series, duplicated IDs, invalid numbers and future dates',()=>{
 const good=item(1),rows=compareChannelPerformance([good,good,item(2,'DEADLINE MODE'),item(3,'3AM',10,NaN),item(4,'3AM',-1)],now);
 assert.equal(rows.length,1);assert.equal(rows[0].videoId,good.videoId);
});
test('live reader scopes jobs and excludes private or different-channel videos',async()=>{
 const channel='UC'+'a'.repeat(22),org='11111111-1111-4111-8111-111111111111',id1='abcdefghij1',id2='abcdefghij2',id3='abcdefghij3';let query='';
 const api=load(path.resolve('lib/flux-studio-youtube-performance.ts'),{
  'server-only':{},'@/lib/flux-studio-upload':{refreshUploadAccess:async()=>({access:'test-token'})},
  '@/lib/supabase-server-rest':{supabaseServerRequest:async q=>{query=q;return [{production_id:'p1',youtube_video_id:id1},{production_id:'p2',youtube_video_id:id2},{production_id:'p3',youtube_video_id:id3}];}},
  '@/lib/flux-studio-performance':{compareChannelPerformance: rows=>rows},
 },'',{URL,URLSearchParams,AbortSignal,fetch:async()=>({ok:true,json:async()=>({items:[
   {id:id1,snippet:{channelId:channel,title:'Own',publishedAt:'2026-11-01T00:00:00Z'},status:{privacyStatus:'public'},statistics:{viewCount:'300'}},
   {id:id2,snippet:{channelId:channel,title:'Private',publishedAt:'2026-11-01T00:00:00Z'},status:{privacyStatus:'private'},statistics:{viewCount:'300'}},
   {id:id3,snippet:{channelId:'UC'+'b'.repeat(22),title:'Other',publishedAt:'2026-11-01T00:00:00Z'},status:{privacyStatus:'public'},statistics:{viewCount:'300'}}]})})});
 const result=await api.getOwnChannelPerformance({actor:{organizationId:org,userId:'user'},youtubeChannelId:channel,productions:[{id:'p1',series:'3AM',duration_seconds:3600},{id:'p2',series:'3AM',duration_seconds:3600},{id:'p3',series:'3AM',duration_seconds:3600}]});
 assert.ok(query.includes('organization_id=eq.'+org));assert.ok(query.includes('channel_id=eq.'+channel));assert.equal(result.matched,1);assert.equal(result.observations[0].videoId,id1);
});
