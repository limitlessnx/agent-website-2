import Link from "next/link";
import { redirect } from "next/navigation";
import { getHomeStudioOverview } from "@/lib/flux-studio-home";
import { youtubeConfig } from "@/lib/flux-studio-youtube";
import YouTubeUploadForm from "./YouTubeUploadForm";

export const dynamic="force-dynamic";
export const metadata={title:"Flux Studio | Fluxknight"};
export default async function FluxStudioHome({searchParams}:{searchParams:Promise<{youtube?:string}>}) {
  const studio=await getHomeStudioOverview().catch(()=>({state:"unavailable" as const}));
  if(studio.state==="denied") redirect("/dashboard/platform");
  const {youtube}=await searchParams;
  const canConnect=studio.state==="ready" && (()=>{try{return youtubeConfig().orgId===studio.actor.organizationId;}catch{return false;}})();
  return <main className="admin-page">
    <section className="portal-command-hero"><div><p className="portal-kicker">Fluxknight · Internal media studio</p><h1>Flux Studio</h1><p>Limitlessmind Music · Personal channel production workspace</p></div><Link href="/dashboard/platform">Platform Control Center</Link><Link href="/dashboard/flux-studio/channels">Manage channels</Link></section>
    <section className="portal-card"><h2>YouTube connection</h2><p>Production authorization for channel verification and video uploads. This grants offline access; no automatic uploads will start on connection.</p>
      <p role="status">{studio.state==="ready" && studio.youtubeVerified?"Channel verified; production upload authorization saved.":youtube?"Authorization not completed or not yet verified.":canConnect?"Ready to authorize the configured channel.":"Connection unavailable until the workspace and OAuth configuration are verified."}</p>
      <form method="post" action="/api/flux-studio/youtube/connect"><button className="portal-button" type="submit" disabled={!canConnect}>Connect YouTube</button></form>
    </section>
    {studio.state==="ready"?<>
      <section className="portal-card"><h2>Production overview</h2><p>{studio.productions.length} productions · {studio.assets.length} assets · Drive destination {studio.driveConfigured?"configured (access unverified)":"not configured"}</p></section>
      <section className="portal-card"><h2>Content calendar</h2>{studio.productions.length===0?<p>No production records.</p>:studio.productions.map(p=><article key={p.id}><strong>{p.title}</strong><p>{p.release_date} · {p.series} · {p.duration_seconds/60} min · {p.status}</p></article>)}</section>
      <section className="portal-card"><h2>Media library</h2><p>{studio.assets.length} asset records. Private file access remains disabled.</p></section>
    </>:<section className="portal-card"><p>Workspace not ready. No production or publishing has been started.</p></section>}
    {canConnect && studio.state==="ready" && studio.youtubeVerified?<YouTubeUploadForm/>:null}
    <section className="portal-card"><h2>Automated production</h2><p>Manual production uploads and scheduling are supported by this release. Automatic rendering, publishing dispatch, analytics and Leo management remain disconnected.</p></section>
  </main>;
}
