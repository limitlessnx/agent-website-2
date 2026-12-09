import Link from "next/link";
import { redirect } from "next/navigation";
import { getHomeStudioOverview } from "@/lib/flux-studio-home";
import { youtubeConfig } from "@/lib/flux-studio-youtube";
import YouTubeUploadForm from "./YouTubeUploadForm";
import { getOwnChannelPerformance } from "@/lib/flux-studio-youtube-performance";
import { getChannelWatchAnalytics } from "@/lib/flux-studio-youtube-analytics";

export const dynamic="force-dynamic";
export const metadata={title:"Flux Studio | Fluxknight"};
export default async function FluxStudioHome({searchParams}:{searchParams:Promise<{youtube?:string}>}) {
  const studio=await getHomeStudioOverview().catch(()=>({state:"unavailable" as const}));
  if(studio.state==="denied") redirect("/dashboard/platform");
  const {youtube}=await searchParams;
  const canConnect=studio.state==="ready" && (()=>{try{return youtubeConfig().orgId===studio.actor.organizationId;}catch{return false;}})();
  const performance=studio.state==="ready" && studio.youtubeVerified ? await getOwnChannelPerformance(studio).catch(()=>null) : null;
  const watch=studio.state==="ready" && studio.analyticsVerified ? await getChannelWatchAnalytics(studio).catch(()=>null) : null;
  return <main className="admin-page">
    <section className="portal-command-hero"><div><p className="portal-kicker">Fluxknight · Internal media studio</p><h1>Flux Studio</h1><p>Limitlessmind Music · Personal channel production workspace</p></div><Link href="/dashboard/platform">Platform Control Center</Link></section>
    <section className="portal-card"><h2>YouTube connection</h2><p>Production authorization for channel verification and video uploads. This grants offline access; no automatic uploads will start on connection.</p>
      <p role="status">{youtube==="analytics_connected" && studio.state==="ready" && studio.analyticsVerified?"Analytics authorization saved for the verified channel.":studio.state==="ready" && studio.youtubeVerified?"Channel verified; production upload authorization saved.":youtube?"Authorization not completed or not yet verified.":canConnect?"Ready to authorize the configured channel.":"Connection unavailable until the workspace and OAuth configuration are verified."}</p>
      <form method="post" action="/api/flux-studio/youtube/connect"><button className="portal-button" type="submit" disabled={!canConnect}>Connect YouTube</button></form>
    </section>
    {studio.state==="ready"?<>
      <section className="portal-card"><h2>Production overview</h2><p>{studio.productions.length} productions · {studio.assets.length} assets · Drive destination {studio.driveConfigured?"configured (access unverified)":"not configured"}</p></section>
      <section className="portal-card"><h2>Content calendar</h2>{studio.productions.length===0?<p>No production records.</p>:studio.productions.map(p=><article key={p.id}><strong>{p.title}</strong><p>{p.release_date} · {p.series} · {p.duration_seconds/60} min · {p.status}</p></article>)}</section>
      <section className="portal-card"><h2>Media library</h2><p>{studio.assets.length} asset records. Private file access remains disabled.</p></section>
    </>:<section className="portal-card"><p>Workspace not ready. No production or publishing has been started.</p></section>}
    {canConnect && studio.state==="ready" && studio.youtubeVerified?<YouTubeUploadForm/>:null}
    <section className="portal-card"><h2>Channel performance</h2>
      <p>Public views for videos delivered by Flux Studio. Views per day are a rough comparison, not click-through, retention or proof that a title or thumbnail caused a result.</p>
      {!performance?<p>Performance data is not available yet.</p>:performance.observations.length===0?<p>No eligible videos yet: comparisons require at least 200 views and seven days after publication.</p>:<ul>{performance.observations.map(v=><li key={v.videoId}><a href={"https://www.youtube.com/watch?v="+v.videoId} target="_blank" rel="noreferrer">{v.title}</a> · {v.series} · {v.views.toLocaleString()} views · {Math.round(v.viewsPerDay).toLocaleString()} views/day {v.relative===null?"· not enough comparable videos":`· ${v.relative.toFixed(2)}× comparable median (${v.peerCount} videos)`}</li>)}</ul>}
      <p>Comparisons use the same series, similar duration and age. They update when this page is loaded; videos without a verified Flux Studio delivery record are excluded.</p>
      {canConnect && studio.state==="ready" && studio.youtubeVerified?<><h3>YouTube Analytics</h3><p>Read-only access provides real watch time and viewing duration for verified Flux Studio deliveries. It does not enable publishing.</p><p>{studio.analyticsVerified?"Analytics authorization saved.":"Analytics access is not connected."}</p><form method="post" action="/api/flux-studio/youtube/connect"><input type="hidden" name="purpose" value="analytics"/><button className="portal-button" type="submit">{studio.analyticsVerified?"Reconnect analytics":"Connect analytics"}</button></form>{studio.analyticsVerified?(!watch?<p>Analytics data is unavailable.</p>:watch.rows.length===0?<p>No analytics records for delivered videos in this period.</p>:<><p>Report window: {watch.startDate} to {watch.endDate}. YouTube may report data with a delay.</p><ul>{watch.rows.map(v=><li key={v.videoId}><a href={"https://www.youtube.com/watch?v="+v.videoId} target="_blank" rel="noreferrer">{v.series} video</a> · {v.views.toLocaleString()} views · {Math.round(v.minutesWatched).toLocaleString()} minutes watched · {Math.round(v.averageSeconds)} seconds average viewing</li>)}</ul></>):null}</>:null}
    </section>
    <section className="portal-card"><h2>Automated production</h2><p>Manual production uploads and scheduling are supported by this release. Automatic rendering, publishing dispatch and Leo management remain disconnected.</p></section>
  </main>;
}
