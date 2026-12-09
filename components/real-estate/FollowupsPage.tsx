import Link from "next/link";
import { attentionPage, listDueFollowupIds } from "@/lib/real-estate-attention";
import { realEstateWorkspacePaths } from "@/lib/real-estate-workspace";
import FollowupControlCenter from "@/components/admin/FollowupControlCenter";
import { getFollowupControlSummary } from "@/lib/followup-control";
import { getCampaignAudienceLeads } from "@/lib/lead-profile-service";
import { requireRealEstateAccess } from "@/lib/real-estate-access";
import { getLeadFollowupStates } from "@/lib/lead-followup-state";

export const dynamic = "force-dynamic";

export default async function FollowupsPage({surface="dashboard", searchParams}:{surface?:"dashboard"|"portal"; searchParams?: Promise<{ attention?: string; page?: string }> }={}) {
  const scope=await requireRealEstateAccess("followups.read",surface);
  const params = await searchParams;
  const dueOnly = params?.attention === "due";
  const page = attentionPage(params?.page);
  const size = 25;
  const paths = realEstateWorkspacePaths(surface);
  const [summaryResult, leads, followupStates] = await Promise.all([
    (async () => {
      const ids = dueOnly ? await listDueFollowupIds(scope.organizationId) : undefined;
      const summary = await getFollowupControlSummary(scope.organizationId, ids?.slice((page - 1) * size, page * size));
      if (dueOnly && !summary.configured) throw new Error("Follow-up data is unavailable.");
      return { summary, total: ids?.length, error: "" };
    })().catch(() => ({ summary: null, total: undefined, error: "Follow-up records could not be loaded. The page is available, but its live data needs attention." })),
    getCampaignAudienceLeads(scope.organizationId,1000).catch(() => []),
    getLeadFollowupStates(scope.organizationId).catch(() => null),
  ]);
  const summaryError = summaryResult.error;
  const summary = summaryResult.summary || {
    configured: false,
    asOf: 0, // No live records exist in this fallback; do not invent a successful read time.
    sequences: [],
    steps: [],
    enrollments: [],
    logs: [],
    statusSummary: { upcoming: 0, due: 0, overdue: 0, completed: 0, failed: 0, cancelled: 0, paused: 0, optedOut: 0, stopped: 0, closed: 0, unknown: 0, draft: 0, unscheduled: 0 },
  };

  const active = followupStates ? Object.values(followupStates).filter(item => item.active).length : null;
  const scheduled = summary.statusSummary.upcoming;
  const dueNow = summary.statusSummary.due;
  const overdue = summary.statusSummary.overdue;
  const logFailures = summary.logs.filter((item: { status?: string | null }) => ["failed", "error", "blocked", "unknown"].includes(String(item.status).toLowerCase())).length;
  const attention = logFailures;

  return (
    <div className="admin-page real-estate-page">
      <div className="admin-page-header">
        <div>
          <p className="admin-kicker">{scope.name}</p>
          <h1>Follow-up Control</h1>
          <p>Manage Maia-managed reminders and follow-up actions from one clean workspace.</p>
        </div>
        <span className={attention ? "admin-status warning" : "admin-status live"}>
          {summaryError || !followupStates ? "Status unavailable" : attention ? `${attention} need attention` : "No recorded failures"}
        </span>
      </div>

      {dueOnly ? <nav className="real-estate-links" aria-label="Follow-up views">
        <Link href={paths.followups}>All follow-ups</Link>
        {page > 1 ? <Link href={`?attention=due&page=${page - 1}#client-followups`}>← Previous</Link> : null}
        {(summaryResult.total ?? 0) > page * size ? <Link href={`?attention=due&page=${page + 1}#client-followups`}>Next →</Link> : null}
      </nav> : null}

      {!dueOnly ? <div className="admin-metric-grid">
        <article className="admin-metric-card"><p>Active follow-ups</p><strong>{active ?? "—"}</strong><span>Unique clients currently inside an active sequence</span></article>
        <article className="admin-metric-card"><p>Upcoming</p><strong>{summaryError ? "—" : scheduled}</strong><span>Waiting for the next action</span></article>
        <article className="admin-metric-card"><p>Due now</p><strong>{summaryError ? "—" : dueNow}</strong><span>Ready for today&apos;s step</span></article>
        <article className="admin-metric-card"><p>Overdue</p><strong>{summaryError ? "—" : overdue}</strong><span>Missed by more than 24 hours</span></article>
        <article className="admin-metric-card"><p>Built-in cadence</p><strong>Ongoing</strong><span>Maia steps: days 1, 3, 7, 14, 21, 30, then every 14 days</span></article>
        <article className="admin-metric-card"><p>Needs attention</p><strong>{summaryError ? "—" : attention}</strong><span>Failed or blocked actions requiring review</span></article>
      </div> : null}

      {summaryError || !followupStates ? <section className="admin-panel" role="alert"><div className="admin-list-row compact attention-danger"><div><strong>Follow-up data is temporarily unavailable</strong><span>{summaryError || "Active client counts could not be loaded. Refresh to retry."}</span></div><span className="admin-status warning">Data unavailable</span></div></section> : null}
      <FollowupControlCenter
        key={dueOnly ? `due-${page}` : "all"}
        dueOnly={dueOnly}
        dueTotal={summaryResult.total}
        controlEndpoint={surface==="portal"?"/api/portal/real-estate/followups":undefined}
        draftsEndpoint={surface==="portal"?"/api/portal/real-estate/followup-drafts":undefined}
        configured={summary.configured}
        now={summary.asOf}
        loadError={summaryError}
        leads={leads.map((lead) => ({ id:String(lead.id), name:String(lead.name || ""), phone:String(lead.phone || "") }))}
        sequences={summary.sequences}
        steps={summary.steps}
        enrollments={summary.enrollments}
        logs={summary.logs}
        automationIssues={attention}
      />
    </div>
  );
}
