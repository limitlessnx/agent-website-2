import Link from "next/link";
import { redirect } from "next/navigation";
import { getFluxStudioOverview } from "@/lib/flux-studio";

export const dynamic = "force-dynamic";
export const metadata = { title: "Flux Studio | Fluxknight" };

export default async function FluxStudioPage() {
  const studio = await getFluxStudioOverview();
  if (studio.state === "denied") redirect("/portal");
  if (studio.state !== "ready") return <main className="portal-page">
    <section className="portal-card"><h1>Flux Studio</h1><p>{studio.state === "disabled" ? "This workspace has not been enabled for media production." : "Studio is temporarily unavailable. No production has been started."}</p><Link href="/portal">Back to workspace</Link></section>
  </main>;
  const counts = { planned: 0, active: 0, review: 0, approved: 0 };
  for (const p of studio.productions) {
    if (p.status === "planned") counts.planned++;
    if (["queued","rendering"].includes(p.status)) counts.active++;
    if (p.status === "review") counts.review++;
    if (p.status === "approved") counts.approved++;
  }
  return <main className="portal-page">
    <section className="portal-command-hero">
      <div><p className="portal-kicker">Fluxknight · Flux Studio</p><h1>{studio.channel}</h1><p>Production calendar and media library. Read-only pilot; automatic rendering and publishing are not connected.</p></div>
      <Link href="/portal">Back to workspace</Link>
    </section>
    <section className="portal-card" aria-label="Production summary">
      <h2>Production overview</h2>
      <p>Latest view: up to 100 productions and 500 asset records.</p>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:16}}>
        {Object.entries(counts).map(([name,count]) => <div key={name}><strong style={{fontSize:28}}>{count}</strong><p>{name}</p></div>)}
      </div>
      <p>Drive destination: {studio.driveConfigured ? "Configured (worker access unverified)" : "Not configured"}</p>
    </section>
    <section className="portal-card" aria-label="Content calendar">
      <h2>Content calendar</h2>
      {studio.productions.length === 0 ? <p>No production records yet.</p> : <div style={{display:"grid",gap:12}}>
        {studio.productions.map(p => <article key={p.id} style={{borderBottom:"1px solid currentColor",paddingBlock:12}}>
          <strong>{p.title}</strong><p>{p.release_date} · {p.series} · {p.duration_seconds / 60} min · {p.status}</p>
          <small>{studio.assets.filter(a => a.production_id === p.id).length} asset records</small>
        </article>)}
      </div>}
    </section>
    <section className="portal-card"><h2>Media library</h2>
      <p>{studio.assets.length} recorded assets. File previews and downloads will require verified organization-scoped access.</p>
      <ul>{studio.assets.map(a => <li key={a.id}>{a.kind} · attempt {a.attempt} · {Math.round(a.size_bytes / 1024)} KB</li>)}</ul>
    </section>
  </main>;
}
