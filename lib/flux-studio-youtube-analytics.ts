import "server-only";
import {hasAnalyticsScopes,youtubeConfig} from "@/lib/flux-studio-youtube";
import {supabaseServerRequest} from "@/lib/supabase-server-rest";

export type AnalyticsStudio={actor:{organizationId:string;userId:string};youtubeChannelId:string;productions:Array<{id:string;series:string;duration_seconds:number}>};
type Job={production_id:string;youtube_video_id:string|null};
export async function getChannelWatchAnalytics(studio:AnalyticsStudio, now=Date.now()) {
  const config=youtubeConfig(),org=studio.actor.organizationId,channel=studio.youtubeChannelId;
  if(config.orgId!==org || !/^UC[A-Za-z0-9_-]{22}$/.test(channel) || !Number.isFinite(now))throw Error("Analytics unavailable");
  const jobs=await supabaseServerRequest<Job[]>(`flux_studio_youtube_jobs?organization_id=eq.${org}&channel_id=eq.${channel}&state=eq.uploaded&select=production_id,youtube_video_id&order=updated_at.desc&limit=50`);
  const productions=new Map(studio.productions.map(p=>[p.id,p]));
  const selected=jobs.filter(j=>j.youtube_video_id && /^[A-Za-z0-9_-]{11}$/.test(j.youtube_video_id) && productions.has(j.production_id));
  if(!selected.length)return {rows:[],startDate:null,endDate:null};
  const credential=await supabaseServerRequest<{refresh_token?:string;scope?:string}>("rpc/get_organization_integration_credentials",{method:"POST",body:JSON.stringify({p_organization_id:org,p_provider:"flux_studio_youtube_analytics"})});
  if(!credential.refresh_token||!hasAnalyticsScopes(credential.scope))throw Error("Analytics authorization unavailable");
  const tokenResponse=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,refresh_token:credential.refresh_token,grant_type:"refresh_token"}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
  const token=await tokenResponse.json();
  if(!tokenResponse.ok||typeof token.access_token!=="string"||(token.scope&&!hasAnalyticsScopes(token.scope)))throw Error("Analytics authorization unavailable");
  const headers={Authorization:"Bearer "+token.access_token};
  const identity=await fetch("https://www.googleapis.com/youtube/v3/channels?part=id&mine=true",{headers,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
  const channelBody=await identity.json();
  if(!identity.ok||!Array.isArray(channelBody.items)||channelBody.items.length!==1||channelBody.items[0]?.id!==channel)throw Error("Analytics channel mismatch");
  const endDate=new Date(now-2*86400000).toISOString().slice(0,10),startDate=new Date(now-29*86400000).toISOString().slice(0,10);
  const url=new URL("https://youtubeanalytics.googleapis.com/v2/reports");
  url.search=new URLSearchParams({ids:"channel==MINE",startDate,endDate,metrics:"views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage",dimensions:"video",filters:"video=="+selected.map(j=>j.youtube_video_id).join(","),maxResults:"50"}).toString();
  const report=await fetch(url,{headers,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
  const body=await report.json();
  if(!report.ok||!Array.isArray(body.columnHeaders)||(body.rows!=null && !Array.isArray(body.rows)))throw Error("Analytics report unavailable");
  const cols=body.columnHeaders.map((x:{name?:unknown})=>x.name);
  const names=["video","views","estimatedMinutesWatched","averageViewDuration","averageViewPercentage"];
  if(names.some(name=>cols.filter((c:unknown)=>c===name).length!==1))throw Error("Unexpected analytics columns");
  const byVideo=new Map(selected.map(j=>[j.youtube_video_id,j]));const seen=new Set<string>();
  const rows=[];
  for(const raw of body.rows||[]){
    if(!Array.isArray(raw))continue;
    const id=raw[cols.indexOf("video")],job=byVideo.get(id),production=job&&productions.get(job.production_id);
    const values=names.slice(1).map(name=>raw[cols.indexOf(name)]);
    if(typeof id!=="string"||seen.has(id)||!production||values.some(n=>typeof n!=="number"||!Number.isFinite(n)||n<0)||!Number.isSafeInteger(values[0]))continue;
    seen.add(id);rows.push({videoId:id,series:production.series,views:values[0],minutesWatched:values[1],averageSeconds:values[2],averagePercentage:values[3]});
  }
  return {rows,startDate,endDate};
}
