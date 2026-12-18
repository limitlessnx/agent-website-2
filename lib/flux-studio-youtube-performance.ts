import "server-only";
import {refreshUploadAccess} from "@/lib/flux-studio-upload";
import {supabaseServerRequest} from "@/lib/supabase-server-rest";
import {compareChannelPerformance} from "@/lib/flux-studio-performance";

type Studio={actor:{organizationId:string;userId:string};youtubeChannelId:string;productions:Array<{id:string;series:string;duration_seconds:number}>};
type Job={production_id:string;youtube_video_id:string|null};
export async function getOwnChannelPerformance(studio:Studio) {
  const channel=studio.youtubeChannelId,org=studio.actor.organizationId;
  if(!/^UC[A-Za-z0-9_-]{22}$/.test(channel)||!/^[0-9a-f-]{36}$/i.test(org)) throw Error("Channel unavailable");
  const jobs=await supabaseServerRequest<Job[]>(`flux_studio_youtube_jobs?organization_id=eq.${org}&channel_id=eq.${channel}&state=eq.uploaded&select=production_id,youtube_video_id&order=updated_at.desc&limit=50`);
  const byProduction=new Map(studio.productions.map(p=>[p.id,p]));
  const selected=jobs.filter(j=>j.youtube_video_id && /^[A-Za-z0-9_-]{11}$/.test(j.youtube_video_id) && byProduction.has(j.production_id));
  if(!selected.length)return {observations:[],matched:0,observedAt:new Date().toISOString()};
  const {access}=await refreshUploadAccess(studio.actor,channel);
  const url=new URL("https://www.googleapis.com/youtube/v3/videos");
  url.search=new URLSearchParams({part:"snippet,statistics,status",id:selected.map(j=>j.youtube_video_id).join(","),maxResults:"50"}).toString();
  const response=await fetch(url,{headers:{Authorization:"Bearer "+access},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
  const data=await response.json();
  if(!response.ok||!Array.isArray(data.items))throw Error("Channel observations unavailable");
  const videoJobs=new Map(selected.map(j=>[j.youtube_video_id,j]));
  const rows=[];
  for(const item of data.items){
    const job=videoJobs.get(item.id),production=job&&byProduction.get(job.production_id);
    if(!production||item.snippet?.channelId!==channel||item.status?.privacyStatus!=="public"||typeof item.snippet?.title!=="string"||typeof item.snippet?.publishedAt!=="string"||!/^(0|[1-9]\d*)$/.test(item.statistics?.viewCount||""))continue;
    const views=Number(item.statistics.viewCount);if(!Number.isSafeInteger(views))continue;
    rows.push({videoId:item.id,series:production.series,title:item.snippet.title,publishedAt:item.snippet.publishedAt,durationSeconds:production.duration_seconds,views});
  }
  return {observations:compareChannelPerformance(rows),matched:rows.length,observedAt:new Date().toISOString()};
}
