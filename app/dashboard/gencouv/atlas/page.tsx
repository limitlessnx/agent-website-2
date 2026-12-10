import Link from "next/link";
import { redirect } from "next/navigation";
import { requireGencouvAdmin } from "@/lib/gencouv-admin";
import AtlasCampaignSpend from "@/components/gencouv/AtlasCampaignSpend";
import AtlasGuides from "@/components/gencouv/AtlasGuides";
import AtlasHandover from "@/components/gencouv/AtlasHandover";

export const dynamic = "force-dynamic";

type Subscriber = {
  chat_id: number; first_name: string; telegram_username: string | null; source: string | null; consent: boolean;
  interest: string | null; stage: string; community_status:string; created_at: string; last_seen_at: string;
};
type Report = {id:number;version:number;state:string;preview_state:string;scheduled_at:string;created_at:string};
type ReportMetrics = {report_id:number;recipients:number;accepted:number;clicked_links:number;joins_after_acceptance:number};
type Campaign = {source:string;starts:number;opted_in:number;confirmed_joins:number;explored:number;onboarding_requested:number;funding_reported:number;amount_usd:number|null};
type Interaction = {update_id:number;chat_id:number;action:string;created_at:string};
type Guide = {step:string;instruction:string;media_url:string|null};
type Alert = {id:number;queue_name:string;entry_id:number;issue:string;state:string};

export default async function AtlasDashboard() {
  const scope = await requireGencouvAdmin().catch(() => null);
  if (!scope) redirect("/dashboard/gencouv");
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const [total, newToday, optedIn, nexus, ironclad, connected, members, joinsToday, recent, reports, pendingFollowups, uncertainFollowups, campaigns, aiUsage, interactions, guides, handovers, alerts, alertRowsResult, reportMetrics] = await Promise.all([
    scope.db.from("gencouv_atlas_subscribers").select("chat_id", {count:"exact", head:true}),
    scope.db.from("gencouv_atlas_subscribers").select("chat_id", {count:"exact", head:true}).gte("created_at", today.toISOString()),
    scope.db.from("gencouv_atlas_subscribers").select("chat_id", {count:"exact", head:true}).eq("consent", true),
    scope.db.from("gencouv_atlas_subscribers").select("chat_id", {count:"exact", head:true}).eq("interest", "nexus"),
    scope.db.from("gencouv_atlas_subscribers").select("chat_id", {count:"exact", head:true}).eq("interest", "ironclad"),
    scope.db.from("gencouv_atlas_subscribers").select("chat_id", {count:"exact", head:true}).eq("stage", "connected_reported"),
    scope.db.from("gencouv_atlas_subscribers").select("chat_id", {count:"exact", head:true}).eq("community_status", "member"),
    scope.db.from("gencouv_atlas_subscribers").select("chat_id", {count:"exact", head:true}).gte("community_joined_at", today.toISOString()),
    scope.db.from("gencouv_atlas_subscribers").select("chat_id,first_name,telegram_username,source,consent,interest,stage,community_status,created_at,last_seen_at").order("last_seen_at", {ascending:false}).limit(100),
    scope.db.from("gencouv_atlas_reports").select("id,version,state,preview_state,scheduled_at,created_at").order("created_at",{ascending:false}).limit(20),
    scope.db.from("gencouv_atlas_followups").select("id",{count:"exact",head:true}).eq("state","pending"),
    scope.db.from("gencouv_atlas_followups").select("id",{count:"exact",head:true}).eq("state","uncertain"),
    scope.db.rpc("gencouv_atlas_campaign_metrics"),
    scope.db.rpc("gencouv_atlas_ai_usage_today"),
    scope.db.from("gencouv_atlas_interactions").select("update_id,chat_id,action,created_at").order("created_at",{ascending:false}).limit(50),
    scope.db.from("gencouv_atlas_guides").select("step,instruction,media_url"),
    scope.db.from("gencouv_atlas_subscribers").select("chat_id,first_name,handover_requested_at").eq("handover_status","requested").order("handover_requested_at",{ascending:true}).limit(100),
    scope.db.from("gencouv_atlas_operational_alerts").select("id",{count:"exact",head:true}).in("state",["pending","sending","failed","uncertain"]),
    scope.db.from("gencouv_atlas_operational_alerts").select("id,queue_name,entry_id,issue,state").order("id",{ascending:false}).limit(50),
    scope.db.rpc("gencouv_atlas_recent_report_metrics"),
  ]);
  const unavailable = [total, newToday, optedIn, nexus, ironclad, connected, members, joinsToday, recent, reports, pendingFollowups, uncertainFollowups, campaigns, aiUsage, interactions, guides, handovers, alerts, alertRowsResult, reportMetrics].some(result => result.error);
  const subscribers = (recent.data ?? []) as Subscriber[];
  const reportRows = (reports.data ?? []) as Report[];
  const metrics=(reportMetrics.data ?? []) as ReportMetrics[];
  const campaignRows = (campaigns.data ?? []) as Campaign[];
  const usage=aiUsage.data as {calls:number;input_tokens:number;output_tokens:number;failed:number}|null;
  const interactionRows=(interactions.data ?? []) as Interaction[];
  const guideRows=(guides.data ?? []) as Guide[];
  const alertRows=(alertRowsResult.data ?? []) as Alert[];
  const metric = (value: number | null) => value === null ? "Unavailable" : value.toLocaleString("en");
  return <main className="admin-page" style={{padding:"24px 16px"}}>
    <header><Link href="/dashboard/gencouv">← Gencouv dashboard</Link><p className="gencouv-section-label">GENCOUV · TELEGRAM</p><h1>Atlas subscribers</h1><p>Subscriber activity and customer-reported onboarding stages.</p></header>
    {unavailable ? <p role="alert">Atlas data is unavailable. Check database configuration and migrations.</p> : <>
      <div className="admin-metric-grid">
        {[{label:"Subscribers",value:total.count},{label:"New today (UTC)",value:newToday.count},{label:"Updates opted in",value:optedIn.count},{label:"Confirmed community members",value:members.count},{label:"Confirmed first joins today (UTC)",value:joinsToday.count},{label:"Nexus interest",value:nexus.count},{label:"Ironclad interest",value:ironclad.count},{label:"Connections reported",value:connected.count}].map(item => <article className="admin-panel" key={item.label}><p>{item.label}</p><strong>{metric(item.value)}</strong></article>)}
      </div>
      <section className="admin-panel"><div className="admin-panel-header"><div><h2>Recent activity</h2><p>Latest 100 subscribers. A reported connection is not broker verification.</p></div></div>
        <div style={{overflowX:"auto"}}><table style={{width:"100%",minWidth:720,borderCollapse:"collapse",textAlign:"left"}}><thead><tr><th>Name / Telegram ID</th><th>Campaign</th><th>Interest</th><th>Stage</th><th>Consent</th><th>Last interaction</th></tr></thead><tbody>
          {subscribers.map(s => <tr key={s.chat_id} style={{borderTop:"1px solid var(--admin-border)"}}><td style={{padding:"12px 4px"}}>{s.first_name || "Unknown"}{s.telegram_username ? ` · @${s.telegram_username}` : ""} · {s.chat_id}</td><td>{s.source || "Unknown"}</td><td>{s.interest || "Not recorded"}</td><td>{s.stage.replaceAll("_", " ")}</td><td>{s.consent ? "Opted in" : "Not opted in"}</td><td>{new Date(s.last_seen_at).toLocaleDateString("en", {timeZone:"UTC"})}</td></tr>)}
        </tbody></table></div>{subscribers.length === 0 && <p>No subscribers recorded yet.</p>}
      </section>
      <section className="admin-panel"><div className="admin-panel-header"><div><h2>Broadcast reports</h2><p>Approval is handled in the administrator’s private Telegram chat. Telegram acceptance does not mean a message was read.</p></div></div>
        {reportRows.length ? <ul>{reportRows.map(report=>{const m=metrics.find(item=>item.report_id===report.id);return <li key={report.id}>Report {report.id} · version {report.version} · {report.state} · preview {report.preview_state} · scheduled {new Date(report.scheduled_at).toLocaleString("en",{timeZone:"UTC"})} UTC{m?` · ${m.accepted}/${m.recipients} accepted · ${m.clicked_links} recipient links clicked · ${m.joins_after_acceptance} joins observed after acceptance`:""}</li>;})}</ul> : <p>No reports recorded.</p>}
        <p>Joins observed after acceptance are not necessarily caused by a broadcast.</p>
      </section>
      <section className="admin-panel"><h2>Follow-up queue</h2><p>{metric(pendingFollowups.count)} pending · {metric(uncertainFollowups.count)} uncertain. Uncertain outcomes require review before retrying.</p></section>
      <section className="admin-panel"><h2>Operational alerts</h2><p>{metric(alerts.count)} alerts awaiting or unable to complete administrator notification. Check delivery queues before retrying uncertain outcomes.</p>{alertRows.length>0 && <ul>{alertRows.map(alert=><li key={alert.id}>{alert.queue_name} · item {alert.entry_id} · {alert.issue} · notification {alert.state}</li>)}</ul>}</section>
      <section className="admin-panel"><h2>AI routing today (UTC)</h2><p>{usage?.calls ?? 0} calls · {usage?.input_tokens ?? 0} input tokens · {usage?.output_tokens ?? 0} output tokens · {usage?.failed ?? 0} failed. AI selects an approved answer; it does not write subscriber state.</p></section>
      <section className="admin-panel"><h2>Recent interaction summaries</h2><p>Action categories only; message bodies are not stored here.</p>{interactionRows.length?<ul>{interactionRows.map(item=><li key={item.update_id}>{item.chat_id} · {item.action.replaceAll("_"," ")} · {new Date(item.created_at).toLocaleString("en",{timeZone:"UTC"})} UTC</li>)}</ul>:<p>No interactions recorded.</p>}</section>
      <section className="admin-panel"><h2>Onboarding guidance</h2><AtlasGuides guides={guideRows} /></section>
      <section className="admin-panel"><h2>Human handover queue</h2><p>Open customer requests. Marking a request resolved records an administrator action; it does not send a Telegram message.</p><AtlasHandover requests={handovers.data ?? []} /></section>
      <section className="admin-panel"><div className="admin-panel-header"><div><h2>Campaign acquisition</h2><p>Use campaign codes in Telegram start links. Funding is customer-reported; verified customer conversions are not available. The community goal is 50 new members daily.</p></div></div>
        <AtlasCampaignSpend />
        <div style={{overflowX:"auto",marginTop:16}}><table style={{width:"100%",minWidth:900,textAlign:"left"}}><thead><tr><th>Campaign</th><th>Starts</th><th>Opted in</th><th>Confirmed joins</th><th>Explored</th><th>Onboarding</th><th>Funding reported</th><th>Spend</th><th>Cost / subscriber</th><th>Cost / join</th></tr></thead><tbody>{campaignRows.map(c=><tr key={c.source}><td>{c.source}</td><td>{c.starts}</td><td>{c.opted_in}</td><td>{c.confirmed_joins}</td><td>{c.explored}</td><td>{c.onboarding_requested}</td><td>{c.funding_reported}</td><td>{c.amount_usd===null?"Not entered":`$${Number(c.amount_usd).toFixed(2)}`}</td><td>{c.amount_usd!==null&&Number(c.starts)>0?`$${(Number(c.amount_usd)/Number(c.starts)).toFixed(2)}`:"—"}</td><td>{c.amount_usd!==null&&Number(c.confirmed_joins)>0?`$${(Number(c.amount_usd)/Number(c.confirmed_joins)).toFixed(2)}`:"—"}</td></tr>)}</tbody></table></div>
        {!campaignRows.length && <p>No campaign activity recorded yet.</p>}
        <p>Cost per acquired customer is unavailable until independent conversion verification is configured.</p>
      </section>
    </>}
    <p>Bot flag: {process.env.GENCOUV_ATLAS_ENABLED === "true" ? "enabled" : "disabled"} · Follow-ups: {process.env.GENCOUV_ATLAS_FOLLOWUPS_ENABLED === "true" ? "enabled" : "disabled"} · Broadcasts: {process.env.GENCOUV_ATLAS_BROADCASTS_ENABLED === "true" ? "enabled" : "disabled"} · Friday recaps: {process.env.GENCOUV_ATLAS_FRIDAY_ENABLED === "true" ? "enabled" : "disabled"} · AI routing: {process.env.GENCOUV_ATLAS_AI_ENABLED === "true" ? "enabled" : "disabled"} · Edited guides: {process.env.GENCOUV_ATLAS_EDITABLE_GUIDES_ENABLED === "true" ? "enabled" : "disabled"}. Flags do not verify the webhook or delivery worker.</p>
  </main>;
}
