/** Public YouTube Data API observations, not YouTube Analytics or causal evidence. */
export type PerformanceObservation = {videoId:string;series:string;title:string;publishedAt:string;durationSeconds:number;views:number};
export type PerformanceComparison = PerformanceObservation & {ageDays:number;viewsPerDay:number;peerMedian:number|null;peerCount:number;relative:number|null};
const ACTIVE = new Set(["3AM","LOCKED IN","CEO MODE","FLOW STATE","FOCUS MODE"]);
const DAY=86400000;
export function compareChannelPerformance(input:PerformanceObservation[],now=Date.now()):PerformanceComparison[] {
  if(!Number.isFinite(now)) throw Error("Invalid observation time");
  const seen=new Set<string>();
  const valid=input.filter(v=>{
    const date=Date.parse(v.publishedAt),age=(now-date)/DAY;
    if(!/^[\w-]{11}$/.test(v.videoId)||seen.has(v.videoId)||!ACTIVE.has(v.series)||typeof v.title!=="string"||!v.title.trim()||!Number.isFinite(age)||age<7||age>365||!Number.isSafeInteger(v.views)||v.views<200||!Number.isSafeInteger(v.durationSeconds)||v.durationSeconds<1800||v.durationSeconds>10800)return false;
    seen.add(v.videoId); return true;
  }).map(v=>({...v,ageDays:(now-Date.parse(v.publishedAt))/DAY,viewsPerDay:v.views/((now-Date.parse(v.publishedAt))/DAY)}));
  return valid.map(v=>{
    const peers=valid.filter(p=>p.videoId!==v.videoId&&p.series===v.series&&p.durationSeconds>=v.durationSeconds*.75&&p.durationSeconds<=v.durationSeconds*1.25&&p.ageDays>=v.ageDays*.5&&p.ageDays<=v.ageDays*2).map(p=>p.viewsPerDay).sort((a,b)=>a-b);
    // Require three independent comparable videos; no result is a causal conclusion.
    const n=peers.length,median=n>=3?(n%2?peers[(n-1)/2]:(peers[n/2-1]+peers[n/2])/2):null;
    return {...v,peerCount:n,peerMedian:median,relative:median&&median>0?v.viewsPerDay/median:null};
  }).sort((a,b)=>b.viewsPerDay-a.viewsPerDay);
}
