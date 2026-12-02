import Link from "next/link";
import { redirect } from "next/navigation";
import { getFluxStudioOverview } from "@/lib/flux-studio";
import { importStudioWeek, requestStudioState } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Flux Studio | Fluxknight" };

export default async function FluxStudioPage({searchParams}:{searchParams:Promise<{result?:string;youtube?:string}>}) {
  const studio = await getFluxStudioOverview();
  if (studio.state === "denied") redirect("/portal");
  if (studio.state !== "ready") return <main className="portal-page">
    <section className="portal-card"><h1>Flux Studio</h1><p>{studio.state === "disabled" ? "This workspace has not been enabled for media production." : "Studio is temporarily unavailable. No production has been started."}</p><Link href="/portal">Back to workspace</Link></section>
  </main>;
  const {result,youtube}=await searchParams;
  const messages:Record<string,string>={imported:"Seven productions imported.",unchanged:"This week is already imported.",queued:"Production requested. Worker dispatch remains disconnected.",held:"Production held.", "import-failed":"Import rejected or unavailable. Check the manifest and workspace.", "request-failed":"Request rejected or unavailable."};
  const counts = { planned: 0, active: 0, review: 0, approved: 0 };
  for (const p of studio.productions) {
    if (p.status === "planned") counts.planned++;
    if (["queued","rendering"].includes(p.status)) counts.active++;
    if (p.status === "review") counts.review++;
    if (p.status === "approved") counts.approved++;
  }
  return <main className="portal-page">
    <section className="portal-command-hero">
      <div><p className="portal-kicker">Fluxknight · Flux Studio</p><h1>{studio.channel}</h1><p>Production calendar and media library. Management pilot; requests are recorded but rendering and publishing are not connected.</p></div>
      <Link href="/portal">Back to workspace</Link>
    </section>
    <section className="portal-card" aria-label="YouTube connection"><h2>YouTube connection</h2><p>Connect the configured channel for read-only verification. Publishing remains disabled.</p>{youtube === "connected" ? <p role="status">Channel verified and read-only access saved.</p> : youtube ? <p role="status">Connection was not completed. Check the selected channel and configuration.</p> : null}<form method="post" action="/api/flux-studio/youtube/connect"><button className="portal-button" type="submit">Connect YouTube</button></form></section>
    <section className="portal-card" aria-label="Production summary">
      <h2>Production overview</h2>
      <p>Latest view: up to 100 productions and 500 asset records.</p>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:16}}>
        {Object.entries(counts).map(([name,count]) => <div key={name}><strong style={{fontSize:28}}>{count}</strong><p>{name}</p></div>)}
      </div>
      <p>Drive destination: {studio.driveConfigured ? "Configured (worker access unverified)" : "Not configured"}</p>
    </section>
    {result && Object.hasOwn(messages,result) ? <p role="status">{messages[result]}</p> : null}
    <section className="portal-card"><h2>Import weekly content plan</h2><p>Paste the seven-day JSON manifest from Content Director. Existing matching weeks are not duplicated.</p><form action={importStudioWeek}><label htmlFor="manifest">Weekly JSON</label><textarea id="manifest" name="manifest" required rows={5} maxLength={262144} style={{width:"100%",display:"block"}}/><button className="portal-button" type="submit">Import plan</button></form></section>
    <section className="portal-card" aria-label="Content calendar">
      <h2>Content calendar</h2>
      {studio.productions.length === 0 ? <p>No production records yet.</p> : <div style={{display:"grid",gap:12}}>
        {studio.productions.map(p => <article key={p.id} style={{borderBottom:"1px solid currentColor",paddingBlock:12}}>
          <strong>{p.title}</strong><p>{p.release_date} · {p.series} · {p.duration_seconds / 60} min · {p.status}</p>
          <small>{studio.assets.filter(a => a.production_id === p.id).length} asset records</small>
          {["planned","queued","review"].includes(p.status) ? <form action={requestStudioState} style={{display:"flex",gap:8,flexWrap:"wrap"}}><input type="hidden" name="productionId" value={p.id}/>{p.status==="planned" ? <button className="portal-button" name="action" value="request">Request production</button>:null}<button className="portal-button" name="action" value="hold">Hold production</button></form>:null}
        </article>)}
      </div>}
    </section>
    <section className="portal-card"><h2>Media library</h2>
      <p>{studio.assets.length} recorded assets. File previews and downloads will require verified organization-scoped access.</p>
      <ul>{studio.assets.map(a => <li key={a.id}>{a.kind} · attempt {a.attempt} · {Math.round(a.size_bytes / 1024)} KB</li>)}</ul>
    </section>
  </main>;
}
