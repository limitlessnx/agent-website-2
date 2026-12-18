const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const load=require('./helpers/load-typescript.cjs');
const org='11111111-1111-4111-8111-111111111111',channel='UC'+'a'.repeat(22),id='abc123def45',scope='https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly';
function setup({actual=channel,granted=scope,rows=[[id,300,1200,240,7.5]]}={}){
 const queries=[],fetches=[];
 const api=load(path.resolve('lib/flux-studio-youtube-analytics.ts'),{
 'server-only':{},'@/lib/flux-studio-youtube':{youtubeConfig:()=>({orgId:org,clientId:'test',clientSecret:'test'}),hasAnalyticsScopes:s=>s===scope},
 '@/lib/supabase-server-rest':{supabaseServerRequest:async(q,args)=>{queries.push([q,args]);return q.startsWith('rpc/')?{refresh_token:'refresh',scope:granted}:[{production_id:'production',youtube_video_id:id}];}},
 },'',{URL,URLSearchParams,AbortSignal,fetch:async(url,opts)=>{url=String(url);fetches.push(url);if(url.includes('oauth2.googleapis.com'))return {ok:true,json:async()=>({access_token:'token',scope:granted})};if(url.includes('youtube/v3/channels'))return {ok:true,json:async()=>({items:[{id:actual}]})};return {ok:true,json:async()=>({columnHeaders:['video','views','estimatedMinutesWatched','averageViewDuration','averageViewPercentage'].map(name=>({name})),rows})};}});
 return {api,queries,fetches,studio:{actor:{organizationId:org,userId:'admin'},youtubeChannelId:channel,productions:[{id:'production',series:'3AM',duration_seconds:3600}]}};
}
test('retrieves only matched delivery IDs and maps actual watch metrics',async()=>{const f=setup();const r=await f.api.getChannelWatchAnalytics(f.studio,Date.parse('2026-12-04T12:00:00Z'));assert.equal(r.rows.length,1);assert.equal(r.rows[0].minutesWatched,1200);assert.equal(r.rows[0].averageSeconds,240);assert.equal(r.startDate,'2026-11-05');assert.equal(r.endDate,'2026-12-02');assert.ok(f.queries[0][0].includes('organization_id=eq.'+org));assert.ok(f.fetches[2].includes('filters=video%3D%3D'+id));});
test('does not query analytics for wrong account, missing scope or unrelated results',async()=>{let f=setup({actual:'UC'+'b'.repeat(22)});await assert.rejects(f.api.getChannelWatchAnalytics(f.studio));assert.equal(f.fetches.length,2);f=setup({granted:'read-only'});await assert.rejects(f.api.getChannelWatchAnalytics(f.studio));assert.equal(f.fetches.length,0);f=setup({rows:[['xxx123def45',300,1200,240,7.5]]});assert.equal((await f.api.getChannelWatchAnalytics(f.studio)).rows.length,0);});
