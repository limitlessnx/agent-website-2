import Link from "next/link";
import { redirect } from "next/navigation";
import { getHomeStudioActor } from "@/lib/flux-studio-home";
import { readChannelDrafts } from "@/lib/flux-studio-channel-registry";
import { plannedCapacity } from "@/lib/flux-studio-channel-profile";
import { DashboardCard,CardHeader,PageHeader } from "@/components/ui/DashboardPrimitives";
export const dynamic="force-dynamic";
export default async function ChannelsPage({searchParams}:{searchParams:Promise<{result?:string}>}){
  if(!await getHomeStudioActor().catch(()=>null))redirect("/dashboard/platform");
  const registry=await readChannelDrafts().catch(()=>null);
  const {result}=await searchParams;
  const capacity=plannedCapacity(registry?.drafts??[]);
  return <main className="admin-page">
    <PageHeader kicker="Flux Studio" title="Channel manager" description="Separate channel strategies, shared production infrastructure." actions={<Link href="/dashboard/flux-studio">Back to studio</Link>}/>
    <DashboardCard><CardHeader title="Limitlessmind Music" description="Existing primary channel · unchanged publishing pipeline"/><p>Manage its current authorization and calendar in Flux Studio. No new worker has been enabled.</p><Link href="/dashboard/flux-studio">Open current channel</Link></DashboardCard>
    <DashboardCard><CardHeader title="Additional channel profiles" description="Planning only. Drafts do not authorize YouTube, reserve compute or start uploads."/>
      {registry===null?<p role="alert">Registry unavailable; no additional channels can be added.</p>:!registry.enabled?<p>Channel registry disabled pending database validation and rollout.</p>:<>
        {registry.drafts.length===0?<p>No additional channel drafts.</p>:registry.drafts.map(ch=><article key={ch.id} style={{padding:"12px 0",borderBottom:"1px solid var(--fk-border)"}}><strong>{ch.name}</strong><p>{ch.handle} · Draft · {ch.weekly_target} videos/week · {ch.target_duration_minutes} min/video</p><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{ch.creative_brief}</p><small>Monthly planning budget: {ch.monthly_budget_cents===null?"Not set":"$"+(ch.monthly_budget_cents/100).toFixed(2)}</small></article>)}
        <p>{capacity.weeklyVideos} additional planned videos/week · {(capacity.weeklyMinutes/60).toFixed(1)} finished hours/week · ${(capacity.declaredMonthlyBudgetCents/100).toFixed(2)} declared monthly budget ({capacity.unbudgetedChannels} without budgets). Estimates exclude the primary channel and are not resource usage or enforced spending limits.</p>
      </>}
    </DashboardCard>
    {registry?.enabled?<DashboardCard><CardHeader title="Add channel draft" description="No additional subscription required to save a plan."/>
      {result?<p role="status">{result==="saved"?"Draft saved. YouTube connection is not enabled.":"Draft was not saved. Check the fields or an existing handle."}</p>:null}
      <form method="post" action="/api/flux-studio/channels" style={{display:"grid",gap:12}}>
        <label>Channel name <input name="name" required maxLength={120}/></label>
        <label>YouTube handle <input name="handle" placeholder="@yourchannel" required maxLength={31}/></label>
        <label>Creative brief <textarea name="creative_brief" required minLength={10} maxLength={2000} rows={4}/></label>
        <label>Videos per week <input name="weekly_target" type="number" min={1} max={7} defaultValue={3} required/></label>
        <label>Target duration in minutes <input name="target_duration_minutes" type="number" min={1} max={720} defaultValue={60} required/></label>
        <label>Optional monthly planning budget (USD cents; 100 = $1) <input name="monthly_budget_cents" type="number" min={0} max={10000000}/></label>
        <button type="submit" className="portal-button">Save channel draft</button>
      </form></DashboardCard>:null}
  </main>;
}
