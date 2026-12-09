/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  Image as ImageIcon,
  FileText,
  Megaphone,
  MessageCircle,
  MessageSquareText,
  Plus,
  Play,
  Target,
  Users,
  UserRound,
  WalletCards,
  Workflow,
} from "@/components/admin/ServerIcons";
import type { LimitlessDashboardData, OrganizationOperationalItem } from "@/lib/admin-organization-data";
import { formatNaira } from "@/lib/limitless-payments";
import { realEstateWorkspacePaths, type RealEstateSurface } from "@/lib/real-estate-workspace";
import styles from "./DashboardHomeExperience.module.css";
import FluxStudioLaunchCard from "@/components/admin/FluxStudioLaunchCard";
import RevenueHero from "./RevenueHero";
import XposureStudioOverview from "./XposureStudioOverview";

type Metric = { label: string; value: number | string; detail: string; icon: "leads" | "conversations" | "followups" | "qualified" | "revenue" | "reminders" };
type Notice = { title: string; detail: string; href: string; type: string };
type AgentMetric = { label: string; value: number | string };
type Agent = { name: string; role: string; channel: string; status: "live" | "attention" | "limited"; href: string; note: string; metrics: AgentMetric[] };

const icons = { leads: Users, conversations: MessageSquareText, followups: Workflow, qualified: Target, revenue: WalletCards, reminders: CalendarDays };

function noticeTone(type: string) {
  const value = String(type || "").toLowerCase();
  if (value.includes("critical") || value.includes("error") || value.includes("fail")) return styles.critical;
  if (value.includes("attention") || value.includes("warn") || value.includes("pending")) return styles.warning;
  return styles.info;
}

function greeting() {
  const hour = Number(new Intl.DateTimeFormat("en-NG", { hour: "2-digit", hour12: false, timeZone: "Africa/Lagos" }).format(new Date()));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

function shortDate(value: string | null) {
  if (!value) return "No due date";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("en-NG", { month: "short", day: "numeric" }).format(parsed);
}

function isRecent(value?: string) {
  if (!value) return false;
  const time = new Date(value).getTime();
  return Number.isFinite(time) && Date.now() - time < 30 * 24 * 60 * 60 * 1000;
}

function PropertyCard({ property, href }: { property: LimitlessDashboardData["properties"]["items"][number]; href: string }) {
  const status = String(property.status || "active").toLowerCase();
  const badge = property.featured ? "Featured" : isRecent(property.created_at) ? "New" : status === "sold" ? "Sold" : status === "inactive" || status === "draft" ? "Draft" : "Active";
  return (
    <Link href={href} className={styles.propertyCard}>
      <div className={styles.propertyMedia}>
        {property.imageUrl ? <img src={property.imageUrl} alt={property.title} loading="lazy" /> : <div className={styles.propertyPlaceholder} aria-hidden="true"><Building2 size={26} /></div>}
        <span className={styles.propertyBadge}>{badge}</span>
      </div>
      <div className={styles.propertyBody}>
        <div className={styles.propertyTitleRow}><strong>{property.title}</strong><ChevronRight size={15} aria-hidden="true" /></div>
        <span className={styles.propertyLocation}>{[property.location_city, property.location_area].filter(Boolean).join(", ") || "Location not saved"}</span>
        <strong className={styles.propertyPrice}>{property.price || "Price pending"}</strong>
        <span className={styles.propertyType}>{property.type || "Property"}</span>
        <div className={styles.propertyMediaCounts}>
          <span><ImageIcon size={13} /> {property.imageCount} {property.imageCount === 1 ? "photo" : "photos"}</span>
          <span><Play size={13} /> {property.videoCount} {property.videoCount === 1 ? "video" : "videos"}</span>
        </div>
      </div>
    </Link>
  );
}

function LegacyOrganizationView({ metrics, notices, agents, isGencouv }: { metrics: Metric[]; notices: Notice[]; agents: Agent[]; isGencouv: boolean }) {
  return (
    <>
      <div className={styles.metrics} aria-label="Business metrics">
        {metrics.map((metric) => {
          const Icon = icons[metric.icon];
          return <Link key={metric.label} href={!isGencouv ? "/dashboard" : /email/i.test(metric.label) ? "/dashboard/gencouv#email-inbox" : /follow/i.test(metric.label) ? "/dashboard/gencouv#email-control" : /conversation/i.test(metric.label) ? "/dashboard/gencouv#email-inbox" : "/dashboard/gencouv#lead-board"} className={styles.metricCard}><span className={styles.metricIcon}><Icon size={18} /></span><strong>{metric.value}</strong><span>{metric.label}</span><small>{metric.detail}</small></Link>;
        })}
      </div>
      <section className={styles.attentionPanel}>
        <header><div><span className={styles.sectionKicker}>OPERATIONS</span><h2>Needs your attention</h2></div><b>{notices.length}</b></header>
        <div className={styles.noticeList}>
          {notices.slice(0, 4).map((notice, index) => <Link href={notice.href} key={notice.title + "-" + index} className={styles.notice}><span className={[styles.noticeIcon, noticeTone(notice.type)].join(" ")}><AlertTriangle size={16} /></span><div><strong>{notice.title}</strong><small>{notice.detail}</small></div><ChevronRight size={16} /></Link>)}
          {!notices.length ? <div className={styles.clearState}><CheckCircle2 size={18} /><div><strong>No urgent items</strong><span>Current operating signals do not require immediate review.</span></div></div> : null}
        </div>
      </section>
      <section className={styles.teamSection}>
        <header className={styles.sectionHeader}><div><span className={styles.sectionKicker}>AI WORKFORCE</span><h2>Your AI Team</h2></div><Link href="/dashboard/agents">View all agents <ChevronRight size={14} /></Link></header>
        <div className={styles.agentGrid}>
          {agents.map((agent) => <Link href={agent.href} className={styles.agentCard} key={agent.name}><div className={styles.agentHead}><span className={styles.avatar}><Bot size={20} /></span><div><div className={styles.agentTitle}><strong>{agent.name}</strong><span className={[styles.agentStatus, styles[agent.status]].join(" ")}><i />{agent.status === "live" ? "Configured" : agent.status}</span></div><p>{agent.role}</p><small>{agent.channel}</small></div><ChevronRight size={18} /></div><div className={styles.agentMetrics}>{agent.metrics.map((metric) => <div key={metric.label}><strong>{metric.value}</strong><span>{metric.label}</span></div>)}</div><p className={styles.agentNote}>{agent.note}</p></Link>)}
        </div>
      </section>
    </>
  );
}

export default function DashboardHomeExperience({
  name, workspaceName, health, metrics, notices, agents, activity, conversations, limitlessDashboard, xposureDashboard, realEstateWorkspace, showFluxStudio = false, surface = "dashboard",
}: {
  surface?: RealEstateSurface;
  name: string;
  workspaceName?: string;
  health: "Operational" | "Attention" | "Critical";
  metrics: Metric[];
  notices: Notice[];
  agents: Agent[];
  activity: OrganizationOperationalItem[];
  conversations?: OrganizationOperationalItem[];
  limitlessDashboard?: LimitlessDashboardData;
  xposureDashboard?: boolean;
  realEstateWorkspace?: boolean;
  showFluxStudio?: boolean;
}) {
  const paths = realEstateWorkspacePaths(surface);
  const healthy = health === "Operational";
  const limitless = limitlessDashboard;
  const maia = agents.find((agent) => agent.name.toLowerCase() === "maia") || agents[0];

  return (
    <section className={styles.home} aria-label={(workspaceName || "Organization") + " dashboard overview"}>
      <header className={styles.hero}>
        <div className={styles.heroCopy}>
          <span className={styles.eyebrow}>{limitless ? `${(workspaceName || name).toUpperCase()} · COMMAND CENTER` : workspaceName ? workspaceName.toUpperCase() + " · COMMAND CENTER" : "COMMAND CENTER"}</span>
          <h1>{greeting()}, {name} <span aria-hidden="true">👋</span></h1>
          <p>{healthy ? "Here’s what’s happening across your business today." : "Your workspace is active, with a few items that need your attention."}</p>
          <div className={styles.heroStatus}><span className={healthy ? styles.statusDot : styles.statusDotWarning} />{xposureDashboard ? (healthy ? "Workspace data connected" : "Workspace data needs attention") : healthy ? "Workspace data connected" : health}</div>
        </div>
        {maia ? <Link href={maia.href} className={styles.maiaCard}><span className={styles.maiaAvatar}><Bot size={20} /></span><span><strong>{maia.name}</strong><small>{limitless ? `${workspaceName || name} assistant · ` : ""}{maia.status === "live" ? "Configured" : maia.status}</small></span><ChevronRight size={18} /></Link> : null}
      </header>

      {showFluxStudio && surface === "dashboard" ? <FluxStudioLaunchCard /> : null}
      {xposureDashboard ? (
        <XposureStudioOverview workspaceName={workspaceName || name} metrics={metrics} notices={notices} agents={agents} conversations={conversations || []} activity={activity} />
      ) : limitless ? (
        <>
          <RevenueHero
            yearCollected={limitless.financial.yearCollected}
            monthCollected={limitless.financial.monthCollected}
            todayCollected={limitless.financial.todayCollected}
            collected={limitless.financial.collected}
            recentCollectionSeries={limitless.financial.recentCollectionSeries}
            paymentsHref={paths.payments}
            available={limitless.financialAvailable !== false}
          />

          <section className={styles.kpiGrid} aria-label="Business KPIs">
            {metrics.filter((metric) => metric.icon !== "revenue").map((metric) => {
              const Icon = icons[metric.icon];
              const href = metric.icon === "conversations" ? `${paths.conversations}` : metric.icon === "followups" ? paths.followups : metric.icon === "reminders" ? `${paths.payments}#reminder-status` : `${paths.leads}`;
              return <Link href={href} key={metric.label} className={styles.kpiCard}><span className={styles.kpiIcon}><Icon size={16} /></span><strong>{metric.value}</strong><span>{metric.label}</span><small>{metric.detail}</small></Link>;
            })}
          </section>

          {limitless.attention ? (
            <section className={styles.sectionCard} aria-label="Needs Attention">
              <header className={styles.sectionHeader}><div><h2>Needs Attention</h2><p>Open a list to see what needs action.</p></div></header>
              <div className={styles.attentionRows}>
                {[
                  { label: "Follow-ups due", count: limitless.attention.followups, href: paths.followups + "?attention=due#client-followups", Icon: Clock3 },
                  { label: "Inspections to confirm", count: limitless.attention.inspections, href: paths.inspections + "?attention=confirm", Icon: CalendarDays },
                  { label: "Overdue installments", count: limitless.attention.installments, href: paths.payments + "/installments?attention=overdue#installment-list", Icon: CircleDollarSign },
                ].filter(row => row.count !== undefined).map(({ label, count, href, Icon }) => (
                  <Link key={label} href={href} prefetch={false} className={styles.attentionRow}>
                    <span className={styles.paymentAvatar}><Icon size={16} aria-hidden="true" /></span>
                    <strong>{label}</strong>
                    <b className={count ? styles.actionCount : styles.quietCount}>{count ?? "Unavailable"}</b>
                    <ChevronRight size={15} aria-hidden="true" />
                  </Link>
                ))}
              </div>
              {[limitless.attention.followups, limitless.attention.inspections, limitless.attention.installments].every(count => count === undefined || count === 0) ? (
                <div className={styles.clearState}><CheckCircle2 size={18} aria-hidden="true" /><strong>You’re all caught up.</strong></div>
              ) : null}
            </section>
          ) : null}

          <nav className={styles.businessActions} aria-label={`${workspaceName || name} quick actions`}>
            <Link href={`${paths.social}`}><Megaphone size={16} /><span><strong>Flux Social</strong><small>Research & create posts</small></span></Link>
            <Link href={`${paths.propertyEditor}`}><Plus size={16} /><span><strong>Add Property</strong><small>Manage catalog</small></span></Link>
            <Link href={`${paths.leads}`}><UserRound size={16} /><span><strong>Add Lead</strong><small>Capture opportunity</small></span></Link>
            <Link href={`${paths.inspections}`}><CalendarDays size={16} /><span><strong>Schedule Viewing</strong><small>Book a viewing</small></span></Link>
            <Link href={`${paths.conversations}`}><MessageCircle size={16} /><span><strong>Send Message</strong><small>Open conversations</small></span></Link>
            <Link href={`${paths.propertyEditor}`}><FileText size={16} /><span><strong>Create Listing</strong><small>Prepare a listing</small></span></Link>
            <Link href={`${paths.campaigns}`}><Megaphone size={16} /><span><strong>Run Campaign</strong><small>Reach eligible leads</small></span></Link>
          </nav>

          <section className={styles.sectionCard}>
            <header className={styles.sectionHeader}><div><span className={styles.sectionKicker}>{(workspaceName || name).toUpperCase()}</span><h2>Property Catalog</h2><p>Your active property inventory</p></div><Link href={`${paths.propertyEditor}`}>View all <ChevronRight size={14} /></Link></header>
            <div className={styles.propertySummary}><span><b>{limitless.properties.active}</b> active</span><span><b>{limitless.properties.featured}</b> featured</span><span><b>{limitless.properties.sold}</b> sold</span><span><b>{limitless.properties.draft}</b> draft</span></div>
            <div className={styles.propertyCarousel}>{limitless.properties.items.map((property) => <PropertyCard property={property} href={paths.propertyEditor} key={property.id} />)}{!limitless.properties.items.length ? <div className={styles.emptyInline}>No properties are currently available in the catalog.</div> : null}</div>
          </section>

          <div className={styles.twoColumn}>
            <section className={styles.compactCard}>
              <header className={styles.sectionHeader}><div><span className={styles.sectionKicker}>LEAD PIPELINE</span><h2>Opportunity movement</h2></div><Link href={`${paths.leads}`}>See all <ChevronRight size={14} /></Link></header>
              <div className={styles.pipelineGrid}>
                {["New Enquiries", "Qualified", "Viewing Scheduled", "Negotiation"].map((stage) => {
                  const stageItems = activity.filter((item) => {
                    const value = `${item.label} ${item.meta}`.toLowerCase();
                    return stage === "Qualified" ? /qualif|hot|warm/.test(value) : stage === "Viewing Scheduled" ? /view|inspection/.test(value) : stage === "Negotiation" ? /negotiat|offer|deal/.test(value) : !/qualif|hot|warm|view|inspection|negotiat|offer|deal/.test(value);
                  }).slice(0, 3);
                  return <div className={styles.pipelineColumn} key={stage}><header><span>{stage}</span><b>{stageItems.length}</b></header>{stageItems.map((item) => <Link href={item.href} key={`${stage}-${item.id}`}><strong>{item.title}</strong><small>{item.meta}</small></Link>)}{!stageItems.length ? <small className={styles.pipelineEmpty}>No records</small> : null}</div>;
                })}
              </div>
            </section>
            <section className={styles.compactCard}>
              <header className={styles.sectionHeader}><div><span className={styles.sectionKicker}>UPCOMING VIEWINGS</span><h2>Next appointments</h2></div><Link href={`${paths.inspections}`}>See all <ChevronRight size={14} /></Link></header>
              <div className={styles.paymentList}>
                {limitless.upcomingViewings.map((viewing) => {
                  let when = "Time not set";
                  if (viewing.startAt) {
                    try {
                      when = new Date(viewing.startAt).toLocaleString("en-NG", {
                        dateStyle: "medium", timeStyle: "short", timeZone: viewing.timezone,
                      });
                    } catch {
                      when = "Time unavailable";
                    }
                  } else if (viewing.requestedDay) {
                    const day = new Date(viewing.requestedDay + "T00:00:00Z").toLocaleDateString("en-GB", {
                      day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
                    });
                    when = `${day} · Time not set`;
                  }
                  return <Link href={`${paths.inspections}?inspection=${encodeURIComponent(viewing.id)}`} prefetch={false} className={styles.paymentRow} key={viewing.id}>
                    <span className={styles.paymentAvatar}><CalendarDays size={16} /></span>
                    <span className={styles.paymentCopy}><strong>{viewing.title}</strong><small>{[viewing.customerName, when, viewing.assigned ? "Agent assigned" : null].filter(Boolean).join(" · ")}</small></span>
                    <b>{viewing.status}</b><ChevronRight size={15} />
                  </Link>;
                })}
                {!limitless.upcomingViewings.length ? <div className={styles.emptyInline}>{limitless.appointmentsAvailable === false ? "Viewing records unavailable for this role or connection." : "No upcoming viewings are recorded."}</div> : null}
              </div>
            </section>
          </div>

          <div className={styles.twoColumn}>
            <section className={styles.compactCard}>
              <header className={styles.sectionHeader}><div><span className={styles.sectionKicker}>COLLECTIONS</span><h2>Collection Performance</h2></div><span className={styles.periodLabel}>Recorded plans</span></header>
              <div className={styles.collectionBody}>
                <div className={styles.donut} style={{ background: `conic-gradient(var(--fk-success) ${Math.min(100, limitless.financial.collectionRate)}%, var(--fk-brand) 0)` }}><strong>{limitless.financialAvailable === false ? "—" : `${limitless.financial.collectionRate}%`}</strong><span>Collection rate</span></div>
                <div className={styles.collectionLegend}><span><i className={styles.greenDot} />Collected <b>{limitless.financialAvailable === false ? "—" : formatNaira(limitless.financial.collected)}</b></span><span><i className={styles.purpleDot} />Outstanding <b>{limitless.financialAvailable === false ? "—" : formatNaira(limitless.financial.outstanding)}</b></span><span><i className={styles.redDot} />Overdue <b>{limitless.financialAvailable === false ? "—" : formatNaira(limitless.financial.overdue)}</b></span></div>
              </div>
            </section>

            <section className={styles.compactCard}>
              <header className={styles.sectionHeader}><div><span className={styles.sectionKicker}>PAYMENTS</span><h2>Upcoming Payments</h2></div><Link href={`${paths.payments}/installments`}>View all <ChevronRight size={14} /></Link></header>
              <div className={styles.paymentList}>
                {limitless.upcomingPayments.map((payment) => <Link href={`${paths.payments}/installments`} className={styles.paymentRow} key={payment.id}><span className={styles.paymentAvatar}><CircleDollarSign size={16} /></span><span className={styles.paymentCopy}><strong>{payment.clientName}</strong><small>{payment.propertyTitle} · {shortDate(payment.dueDate)}</small></span><b>{formatNaira(payment.amount)}</b><ChevronRight size={15} /></Link>)}
                {!limitless.upcomingPayments.length ? <div className={styles.emptyInline}>{limitless.financialAvailable === false ? "Financial records unavailable for this role or connection." : "No upcoming installment payments are recorded."}</div> : null}
              </div>
            </section>
          </div>

          <section className={styles.sectionCard}>
            <header className={styles.sectionHeader}><div><span className={styles.sectionKicker}>OPERATIONS</span><h2>Workspace notices</h2></div><b className={styles.countBadge}>{notices.length}</b></header>
            <div className={styles.noticeList}>
              {notices.slice(0, 4).map((notice, index) => <Link href={notice.href} key={notice.title + "-" + index} className={styles.notice}><span className={[styles.noticeIcon, noticeTone(notice.type)].join(" ")}><AlertTriangle size={15} /></span><div><strong>{notice.title}</strong><small>{notice.detail}</small></div><ChevronRight size={15} /></Link>)}
              {!notices.length ? <div className={styles.clearState}><CheckCircle2 size={18} /><div><strong>No urgent items</strong><span>Current operating signals do not require immediate review.</span></div></div> : null}
            </div>
          </section>

          <section className={styles.sectionCard}>
            <header className={styles.sectionHeader}><div><span className={styles.sectionKicker}>ACTIVITY</span><h2>Recent Activity</h2><p>Latest persisted business activity from this workspace.</p></div><Link href={`${paths.activity}`}>View all <ChevronRight size={14} /></Link></header>
            <div className={styles.activityList}>
              {activity.slice(0, 5).map((item) => <Link href={item.href} className={styles.activityRow} key={item.id}><span className={styles.activityIcon}><MessageSquareText size={15} /></span><span><strong>{item.title}</strong><small>{item.meta}</small></span><em>{item.label}</em></Link>)}
              {!activity.length ? <div className={styles.emptyInline}>No recent activity is available.</div> : null}
            </div>
          </section>
        </>
      ) : <LegacyOrganizationView metrics={metrics} notices={notices} agents={agents} isGencouv={/gencouv/i.test(workspaceName || name)} />}
      {limitless && agents.filter(agent=>agent.name==="Flux Social").map(agent=><section key={agent.name} className={styles.sectionCard} aria-label={`${workspaceName || name} Flux Social`}><header className={styles.sectionHeader} style={{flexWrap:"wrap"}}><div style={{minWidth:0,flex:"1 1 220px"}}><span className={styles.sectionKicker}>CONTENT WORKSPACE</span><h2>Flux Social</h2><p>{agent.role} · {agent.note}</p></div><Link href={agent.href} style={{flexShrink:0,minHeight:44}}>Open content studio <ChevronRight size={14}/></Link></header><div className={styles.agentMetrics}>{agent.metrics.map(metric=><div key={metric.label}><strong>{metric.value}</strong><span>{metric.label}</span></div>)}</div></section>)}
      {realEstateWorkspace && !xposureDashboard && !limitless ? <section className={styles.sectionCard} aria-label="Real estate management">
        <header className={styles.sectionHeader}><div><span className={styles.sectionKicker}>REAL ESTATE OPERATIONS</span><h2>Estate Catalog & Operations</h2><p>Tenant-scoped listings, viewing requests, human handover, Leo approvals and delivery status.</p></div><Link href="/dashboard/real-estate">Open operations hub <ChevronRight size={14} /></Link></header>
        <div className={styles.businessActions}>
          <Link href="/dashboard/real-estate/estates"><Building2 size={16}/><span><strong>Estate Catalog</strong><small>Profiles, FAQs & policies</small></span></Link>
          <Link href="/dashboard/real-estate/inspections"><CalendarDays size={16}/><span><strong>Leads & Inspections</strong><small>Requests are not bookings</small></span></Link>
          <Link href="/dashboard/real-estate/operations"><Workflow size={16}/><span><strong>Operations</strong><small>Reminders & handovers</small></span></Link>
          <Link href="/dashboard/real-estate/leo"><Bot size={16}/><span><strong>Leo Approvals</strong><small>Activity & execution status</small></span></Link>
        </div>
      </section> : null}
    </section>
  );
}
