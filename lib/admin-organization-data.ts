import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminOrganizationScope } from "@/lib/admin-organization-scope";
import { getWorkflowRegistrySummary } from "@/lib/workflow-registry";
import { getProperties, type PropertyRecord } from "@/lib/limitless-data";
import { isRealtySocialBrand } from "@/lib/social-real-estate-policy";
import { getLeadFollowupStates } from "@/lib/lead-followup-state";
import { getInstallmentReminderCounts } from "@/lib/installment-reminder-counts";
import { getRealEstateAttention, type AttentionCounts } from "@/lib/real-estate-attention";

type MetricIcon = "leads" | "conversations" | "followups" | "qualified" | "revenue" | "reminders";

export type OrganizationHomeMetric = {
  label: string;
  value: number | string;
  detail: string;
  icon: MetricIcon;
};

export type OrganizationNotice = {
  title: string;
  detail: string;
  href: string;
  type: string;
};

export type OrganizationAgentCard = {
  name: string;
  role: string;
  channel: string;
  status: "live" | "attention" | "limited";
  href: string;
  note: string;
  metrics: Array<{ label: string; value: number | string }>;
};

export type OrganizationOperationalItem = {
  id: string;
  title: string;
  meta: string;
  label: string;
  href: string;
  tone: "conversation" | "automation" | "warning" | "muted";
};

export type LimitlessDashboardProperty = PropertyRecord & {
  imageUrl?: string;
  imageCount: number;
  videoCount: number;
  featured?: boolean;
};

export type LimitlessUpcomingPayment = {
  id: string;
  clientName: string;
  propertyTitle: string;
  amount: number;
  dueDate: string | null;
  status: string;
};
export type LimitlessUpcomingViewing = {
  id: string;
  title: string;
  startAt: string | null;
  status: string;
  customerName: string | null;
};

export type LimitlessDashboardData = {
  attention?: AttentionCounts;
  financialAvailable?: boolean;
  appointmentsAvailable?: boolean;
  financial: {
    collected: number;
    yearCollected: number;
    monthCollected: number;
    todayCollected: number;
    outstanding: number;
    overdue: number;
    agreed: number;
    collectionRate: number;
    recentCollectionSeries: number[];
  };
  properties: {
    total: number;
    active: number;
    featured: number;
    sold: number;
    draft: number;
    items: LimitlessDashboardProperty[];
  };
  upcomingPayments: LimitlessUpcomingPayment[];
  upcomingViewings: LimitlessUpcomingViewing[];
};

export type OrganizationOperationalSnapshot = {
  organizationName: string;
  metrics: OrganizationHomeMetric[];
  notices: OrganizationNotice[];
  agents: OrganizationAgentCard[];
  conversations: OrganizationOperationalItem[];
  activity: OrganizationOperationalItem[];
  attentionCount: number;
  limitlessDashboard?: LimitlessDashboardData;
};

function text(value: unknown, fallback = "") {
  const normalized = String(value ?? "").trim();
  return normalized || fallback;
}

function lower(value: unknown) {
  return text(value).toLowerCase();
}

function detailsValue(value: unknown, key: string) {
  if (!value || typeof value !== "object") return "";
  return text((value as Record<string, unknown>)[key]);
}

async function notificationNotices(organizationId: string, customerAudience = false) {
  const admin = createAdminClient();
  const query = admin
    .from("dashboard_notifications")
    .select("id,title,message,severity,action_href,last_seen_at")
    .eq("organization_id", organizationId);
  if (customerAudience) query.in("audience", ["customer", "both"]);
  const { data } = await query
    .is("resolved_at", null)
    .order("last_seen_at", { ascending: false })
    .limit(4);

  return (data || []).map((row) => ({
    title: text(row.title, "Organization notice"),
    detail: text(row.message, "Review this organization signal."),
    href: text(row.action_href, "/dashboard/activity"),
    type: text(row.severity, "attention"),
  }));
}

async function getLimitlessDashboardData(admin: ReturnType<typeof createAdminClient>, organizationId: string, access: RealEstateHomeAccess): Promise<LimitlessDashboardData> {
  const properties = await getProperties(150, organizationId);
  const [planResult, assetResult, viewingResult] = await Promise.all([
    access.financial ? admin
      .from("payment_plans")
      .select("id,client_name,property_title,agreed_price,total_paid,outstanding_balance,installment_amount,next_due_date,status")
      .eq("organization_id", organizationId)
      .limit(500) : Promise.resolve({ data: [], error: null }),
    admin
      .from("media_assets")
      .select("id,property_id,mime_type,metadata,created_at")
      .eq("organization_id", organizationId)
      .eq("direction", "outbound")
      .not("property_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(1000),
    access.appointments ? admin
      .from("appointments")
      .select("id,title,start_at,status,customer_name")
      .eq("organization_id", organizationId)
      .order("start_at", { ascending: true })
      .limit(50) : Promise.resolve({ data: [], error: null }),
  ]);

  const paymentPlans = planResult.data || [];
  const media = assetResult.data || [];
  const mediaByProperty = new Map<string, Array<{ mimeType: string; url?: string }>>();
  for (const asset of media) {
    const list = mediaByProperty.get(String(asset.property_id)) || [];
    const metadata = asset.metadata && typeof asset.metadata === "object" ? asset.metadata as Record<string, unknown> : {};
    const publicUrl = typeof metadata.public_url === "string" && metadata.public_url.startsWith("http") ? metadata.public_url : undefined;
    list.push({ mimeType: String(asset.mime_type || ""), url: publicUrl });
    mediaByProperty.set(String(asset.property_id), list);
  }

  const propertyItems: LimitlessDashboardProperty[] = properties.slice(0, 12).map((property) => {
    const linked = mediaByProperty.get(property.id) || [];
    const images = linked.filter((asset) => asset.mimeType.startsWith("image/"));
    const videos = linked.filter((asset) => asset.mimeType.startsWith("video/"));
    return {
      ...property,
      imageUrl: images[0]?.url || property.drive_photos_link || undefined,
      imageCount: images.length || property.drive_photos_link ? Math.max(1, images.length) : 0,
      videoCount: videos.length,
      featured: lower(property.status) === "featured",
    };
  });

  const now = new Date();
  const lagosParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now).reduce<Record<string, string>>((acc, part) => {
    if (part.type !== "literal") acc[part.type] = part.value;
    return acc;
  }, {});
  const yearKey = String(lagosParts.year);
  const monthKey = `${lagosParts.year}-${lagosParts.month}`;
  const todayKey = `${monthKey}-${lagosParts.day}`;
  const totalCollected = paymentPlans.reduce((sum, plan) => sum + Number(plan.total_paid || 0), 0);
  const agreed = paymentPlans.reduce((sum, plan) => sum + Number(plan.agreed_price || 0), 0);
  const outstanding = paymentPlans.reduce((sum, plan) => sum + Number(plan.outstanding_balance || 0), 0);
  const overduePlans = paymentPlans.filter((plan) => lower(plan.status) === "overdue");
  const overdue = overduePlans.reduce((sum, plan) => sum + Number(plan.outstanding_balance || 0), 0);

  const planIds = paymentPlans.map((plan) => String(plan.id)).filter(Boolean);
  const paymentResult = planIds.length
    ? (await admin
        .from("payment_records")
        .select("amount,payment_date,payment_plan_id")
        .in("payment_plan_id", planIds)
        .order("payment_date", { ascending: false })
        .limit(1000))
    : { data: [], error: null };
  const payments = paymentResult.data || [];
  const yearCollected = payments
    .filter((payment) => String(payment.payment_date || "").slice(0, 4) === yearKey)
    .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const monthCollected = payments
    .filter((payment) => String(payment.payment_date || "").slice(0, 7) === monthKey)
    .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const todayCollected = payments
    .filter((payment) => String(payment.payment_date || "").slice(0, 10) === todayKey)
    .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);

  const upcomingPayments = paymentPlans
    .filter((plan) => plan.next_due_date && !["completed", "cancelled", "paused"].includes(lower(plan.status)))
    .sort((a, b) => String(a.next_due_date).localeCompare(String(b.next_due_date)))
    .slice(0, 5)
    .map((plan) => ({
      id: String(plan.id),
      clientName: text(plan.client_name, "Client"),
      propertyTitle: text(plan.property_title, "Property"),
      amount: Number(plan.installment_amount || plan.outstanding_balance || 0),
      dueDate: plan.next_due_date || null,
      status: text(plan.status, "active"),
    }));
  const upcomingViewings = (viewingResult.data || [])
    .filter((viewing) => !["cancelled", "completed"].includes(lower(viewing.status)))
    .slice(0, 5)
    .map((viewing) => ({
      id: String(viewing.id),
      title: text(viewing.title, "Property viewing"),
      startAt: viewing.start_at || null,
      status: text(viewing.status, "pending"),
      customerName: viewing.customer_name || null,
    }));

  return {
    financialAvailable: access.financial && !planResult.error && !paymentResult.error,
    appointmentsAvailable: access.appointments && !viewingResult.error,
    financial: {
      collected: totalCollected,
      yearCollected,
      monthCollected,
      todayCollected,
      outstanding,
      overdue,
      agreed,
      collectionRate: agreed > 0 ? Math.round((totalCollected / agreed) * 100) : 0,
      recentCollectionSeries: Array.from({ length: 7 }, (_, index) => {
        const day = new Date(now);
        day.setDate(day.getDate() - (6 - index));
        const key = day.toISOString().slice(0, 10);
        return payments
          .filter((payment) => String(payment.payment_date || "").slice(0, 10) === key)
          .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
      }),
    },
    properties: {
      total: properties.length,
      active: properties.filter((property) => lower(property.status) === "active").length,
      featured: properties.filter((property) => lower(property.status) === "featured").length,
      sold: properties.filter((property) => lower(property.status) === "sold").length,
      draft: properties.filter((property) => ["draft", "inactive"].includes(lower(property.status))).length,
      items: propertyItems,
    },
    upcomingPayments,
    upcomingViewings,
  };
}

type RealEstateHomeAccess = { financial: boolean; appointments: boolean; customerAudience?: boolean };
export async function getRealEstateOperationalSnapshot(scope: Pick<AdminOrganizationScope, "organizationId" | "name">, access: RealEstateHomeAccess = { financial: true, appointments: true }): Promise<OrganizationOperationalSnapshot> {
  if (!scope.organizationId || scope.organizationId.startsWith("unavailable:")) throw new Error("Active organization is required.");
  const admin = createAdminClient();
  const [{ data }, { data: paymentPlans }, limitlessDashboard, followupState, reminderCounts, attention] = await Promise.all([
    admin
      .from("leads")
      .select("id,name,phone,email,status,score,budget,location_preference,follow_up_stage,last_follow_up_at,last_contacted_at,created_at,updated_at")
      .eq("organization_id", scope.organizationId)
      .order("updated_at", { ascending: false })
      .limit(500),
    access.financial ? admin
      .from("payment_plans")
      .select("total_paid,status")
      .eq("organization_id", scope.organizationId)
      .limit(500) : Promise.resolve({ data: [], error: null }),
    getLimitlessDashboardData(admin, scope.organizationId, access),
    getLeadFollowupStates(scope.organizationId).catch(() => null),
    access.financial ? getInstallmentReminderCounts(scope.organizationId).catch(() => null) : Promise.resolve(null),
    getRealEstateAttention(scope.organizationId, access),
  ]);

  const leads = data || [];
  const revenueCollected = (paymentPlans || []).reduce((sum, plan) => sum + Number(plan.total_paid || 0), 0);
  const active = leads.filter((lead) => !["closed", "converted", "cold", "opted_out"].includes(lower(lead.status)));
  const conversations = active.filter((lead) =>
    Boolean(lead.last_contacted_at) || ["in_conversation", "contacted", "engaged", "qualified"].some((state) => lower(lead.status).includes(state))
  );
  const followUps = leads.filter((lead) => followupState?.[lead.id]?.active);
  const activeFollowupCount = followupState ? Object.values(followupState).filter(state => state.active).length : null;
  const followupIssues = followupState ? Object.values(followupState).filter(state => state.needsReview).length : 0;
  const qualified = active.filter((lead) => ["hot", "high", "qualified", "ready"].includes(lower(lead.score)) || Number(lead.score || 0) >= 70 || lower(lead.status).includes("qualified"));
  const notices = await notificationNotices(scope.organizationId, access.customerAudience);

  let socialAgent: OrganizationAgentCard | null = {name:"Flux Social",role:"Real Estate Content Editor",channel:scope.name,href:"/dashboard/social",status:"limited",note:"Configure your business's own social connection before scheduling posts.",metrics:[{label:"Recent posts",value:"—"},{label:"In review",value:"—"},{label:"Recent published",value:"—"}]};
  try {
    const brand = await admin.from("social_brands").select("id,organization_id,metadata").eq("organization_id",scope.organizationId).eq("slug","limitless-realty").maybeSingle();
    if(brand.error)throw brand.error;
    if(brand.data&&isRealtySocialBrand(brand.data)){
      const [posts,connection]=await Promise.all([
        admin.from("social_posts").select("status").eq("organization_id",scope.organizationId).eq("brand_id",brand.data.id).order("created_at",{ascending:false}).limit(100),
        admin.from("organization_integrations").select("status,configuration").eq("organization_id",scope.organizationId).eq("provider","meta").maybeSingle(),
      ]);
      if(posts.error)throw posts.error;if(connection.error)throw connection.error;
      const recent=posts.data||[],review=recent.filter(post=>["draft","review"].includes(post.status)).length;
      const connected=connection.data?.status==="connected"&&Boolean(connection.data.configuration?.instagram_login_user_id);
      socialAgent={name:"Flux Social",role:"Real Estate Content Editor",channel:"Limitless Realty · Instagram",href:"/dashboard/social",status:review?"attention":connected?"live":"limited",note:connected?"Stored Instagram identity configured. Sources, final media and explicit scheduling require human review.":"Content studio configured. Connect Limitless Realty's own Instagram account before scheduling.",metrics:[{label:"Recent posts",value:recent.length},{label:"In review",value:review},{label:"Recent published",value:recent.filter(post=>post.status==="published").length}]};
    }
  } catch {
    socialAgent={name:"Flux Social",role:"Real Estate Content Editor",channel:"Limitless Realty",href:"/dashboard/social",status:"limited",note:"Social setup status is unavailable. Open the workspace to retry; Maia and the CRM remain available.",metrics:[]};
  }

  const items = active.slice(0, 12).map((lead) => ({
    id: String(lead.id),
    title: text(lead.name, "Unnamed lead"),
    meta: [lead.phone, lead.location_preference, lead.budget].map((value) => text(value)).filter(Boolean).join(" · ") || `${scope.name} lead`,
    label: text(lead.score || lead.status, "active"),
    href: "/dashboard/limitless/leads",
    tone: (qualified.some((item) => item.id === lead.id) || followUps.some((item) => item.id === lead.id) ? "warning" : "conversation") as OrganizationOperationalItem["tone"],
  }));

  return {
    organizationName: scope.name,
    metrics: [
      { label: "New leads", value: leads.filter((lead) => lower(lead.status) === "new").length, detail: "Entered the workspace CRM", icon: "leads" },
      { label: "Conversations", value: conversations.length, detail: "Leads currently engaged", icon: "conversations" },
      { label: "Follow-ups", value: activeFollowupCount ?? "—", detail: followupState ? `${followupIssues} need review · active clients in canonical sequences` : "Follow-up status unavailable. Open Follow-up Control to retry.", icon: "followups" },
      { label: "Qualified leads", value: qualified.length, detail: "Ready for the next sales step", icon: "qualified" },
      { label: "Installment reminders", value: reminderCounts?.activePlans ?? "—", detail: reminderCounts ? "Active installment plans with reminders enabled" : "Reminder counts unavailable. Open Payments to retry.", icon: "reminders" },
      { label: "Revenue collected", value: new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(revenueCollected), detail: "Recorded payments across installment plans", icon: "revenue" },
    ],
    notices: [
      ...(!followupState ? [{ title: "Follow-up status unavailable", detail: "Active follow-up counts could not be loaded. Retry in Follow-up Control.", href: "/dashboard/limitless/followups", type: "attention" }] : []),
      ...(followupIssues ? [{ title: `${followupIssues} follow-up clients need review`, detail: "A sequence has incomplete consent or failed/unknown message outcomes. Review before retrying.", href: "/dashboard/limitless/followups", type: "attention" }] : []),
      ...(!reminderCounts ? [{ title: "Installment reminder counts unavailable", detail: "Retry in Payments & Installments.", href: "/dashboard/limitless/payments", type: "attention" }] : []),
      ...notices,
      ...followUps.slice(0, Math.max(0, 4 - notices.length)).map((lead) => ({
        title: `Follow up with ${text(lead.name, "lead")}`,
        detail: [lead.phone, lead.location_preference].map((value) => text(value)).filter(Boolean).join(" · ") || "Lead needs follow-up",
        href: "/dashboard/limitless/leads",
        type: "attention",
      })),
    ].slice(0, 4),
    agents: [{
      name: "Maia",
      role: "WhatsApp Sales Agent",
      channel: `WhatsApp · ${scope.name}`,
      status: "live",
      href: "/dashboard/agents/maia",
      note: `${qualified.length} qualified · ${activeFollowupCount ?? "unavailable"} follow-up clients · ${conversations.length} engaged`,
      metrics: [
        { label: "Leads", value: leads.length },
        { label: "Conversations", value: conversations.length },
        { label: "Follow-ups", value: activeFollowupCount ?? "—" },
      ],
    },...(socialAgent?[socialAgent]:[])],
    conversations: items,
    activity: items,
    attentionCount: followupIssues + (!followupState ? 1 : 0) + (!reminderCounts ? 1 : 0),
    limitlessDashboard: { ...limitlessDashboard, attention },
  };
}

async function fluxknightSnapshot(scope: AdminOrganizationScope): Promise<OrganizationOperationalSnapshot> {
  const admin = createAdminClient();
  const [{ data: leads }, { data: conversations }, { data: socialPosts }, notices, workflowSummary] = await Promise.all([
    admin.from("leo_public_leads").select("id,session_id,full_name,email,phone,company_name,status,handoff_requested,qualification,created_at,updated_at").order("updated_at", { ascending: false }).limit(250),
    admin.from("support_conversations").select("id,title,status,priority,summary,created_at,updated_at").order("updated_at", { ascending: false }).limit(250),
    admin.from("social_posts").select("id,title,status,platforms,created_at,updated_at").eq("organization_id", scope.organizationId).order("updated_at", { ascending: false }).limit(100),
    notificationNotices(scope.organizationId),
    getWorkflowRegistrySummary(scope).catch(() => ({ configured: false, workflows: [], runs: [], active: 0, paused: 0, failures: 0, successRate: 0 })),
  ]);

  const leadRows = leads || [];
  const conversationRows = conversations || [];
  const posts = socialPosts || [];
  const followUps = leadRows.filter((lead) => Boolean(lead.handoff_requested) || lower(lead.status).includes("follow") || lower(lead.status).includes("pending"));
  const qualified = leadRows.filter((lead) => {
    const qualification = lead.qualification && typeof lead.qualification === "object" ? lead.qualification as Record<string, unknown> : {};
    return ["qualified", "hot", "ready"].some((state) => lower(lead.status).includes(state)) || lower(qualification.status).includes("qualified") || Number(qualification.score || 0) >= 70;
  });
  const reviewPosts = posts.filter((post) => ["review", "approved"].includes(lower(post.status)));
  const emailWorkflows = workflowSummary.workflows.filter((workflow) => {
    const haystack = `${workflow.name} ${workflow.workflow_key} ${workflow.description || ""} ${workflow.provider}`.toLowerCase();
    return ["email", "resend", "outbound"].some((term) => haystack.includes(term));
  });
  const emailRuns = workflowSummary.runs.filter((run) => {
    const haystack = `${run.workflow_key} ${run.project_id || ""}`.toLowerCase();
    return ["email", "resend", "outbound"].some((term) => haystack.includes(term));
  });
  const emailFailures = emailRuns.filter((run) => ["failed", "timed_out"].includes(run.status)).length;

  const conversationItems: OrganizationOperationalItem[] = [
    ...leadRows.map((lead) => ({
      id: `lead-${lead.id}`,
      title: text(lead.full_name || lead.email || lead.phone, "Leo lead"),
      meta: [lead.company_name, lead.email, lead.phone].map((value) => text(value)).filter(Boolean).join(" · ") || "Captured by public Leo",
      label: text(lead.status, "lead"),
      href: "/dashboard/conversations",
      tone: (lead.handoff_requested ? "warning" : "conversation") as OrganizationOperationalItem["tone"],
    })),
    ...conversationRows.map((conversation) => ({
      id: `support-${conversation.id}`,
      title: text(conversation.title, "Leo conversation"),
      meta: text(conversation.summary, "Super Leo conversation"),
      label: text(conversation.status, "open"),
      href: "/dashboard/conversations",
      tone: (lower(conversation.priority) === "high" ? "warning" : "conversation") as OrganizationOperationalItem["tone"],
    })),
  ].slice(0, 12);

  const activity: OrganizationOperationalItem[] = [
    ...conversationItems,
    ...posts.slice(0, 6).map((post) => ({
      id: `social-${post.id}`,
      title: text(post.title, "Fluxknight social post"),
      meta: Array.isArray(post.platforms) ? post.platforms.join(", ") : "Social AI",
      label: text(post.status, "draft"),
      href: "/dashboard/social",
      tone: (["review", "approved"].includes(lower(post.status)) ? "warning" : "automation") as OrganizationOperationalItem["tone"],
    })),
  ].slice(0, 12);

  return {
    organizationName: scope.name,
    metrics: [
      { label: "Leads captured", value: leadRows.length, detail: "Prospects saved by public Leo", icon: "leads" },
      { label: "Conversations", value: conversationRows.length + new Set(leadRows.map((lead) => lead.session_id).filter(Boolean)).size, detail: "Leo conversation evidence", icon: "conversations" },
      { label: "Follow-ups", value: followUps.length, detail: "Prospects needing human follow-up", icon: "followups" },
      { label: "Qualified leads", value: qualified.length, detail: "Higher-intent Fluxknight prospects", icon: "qualified" },
    ],
    notices: [
      ...notices,
      ...followUps.slice(0, Math.max(0, 4 - notices.length)).map((lead) => ({
        title: `Follow up with ${text(lead.full_name || lead.company_name, "Fluxknight prospect")}`,
        detail: text(lead.email || lead.phone, "Leo requested a human handoff."),
        href: "/dashboard/conversations",
        type: "attention",
      })),
      ...reviewPosts.slice(0, 1).map((post) => ({
        title: "Social content needs review",
        detail: text(post.title, "A Fluxknight social post is waiting in the content pipeline."),
        href: "/dashboard/social/review",
        type: "attention",
      })),
    ].slice(0, 4),
    agents: [
      {
        name: "Leo",
        role: "Sales & Operations Intelligence",
        channel: "Fluxknight · Web + platform",
        status: "live",
        href: "/dashboard/conversations",
        note: `${leadRows.length} captured leads · ${followUps.length} follow-ups · ${conversationRows.length} support conversations`,
        metrics: [
          { label: "Leads", value: leadRows.length },
          { label: "Conversations", value: conversationRows.length },
          { label: "Follow-ups", value: followUps.length },
        ],
      },
      {
        name: "Email Automation",
        role: "Outbound Lead Nurture & Client Proposals",
        channel: "Fluxknight · Email",
        status: emailFailures ? "attention" : emailWorkflows.length ? "live" : "limited",
        href: "/dashboard/email",
        note: emailWorkflows.length
          ? `${emailWorkflows.length} email workflow${emailWorkflows.length === 1 ? "" : "s"} · ${emailRuns.length} recent runs · ${emailFailures} failures`
          : "No Fluxknight email workflow is registered in the current organization scope.",
        metrics: [
          { label: "Workflows", value: emailWorkflows.length },
          { label: "Runs", value: emailRuns.length },
          { label: "Failures", value: emailFailures },
        ],
      },
      {
        name: "Flux Social",
        role: "Agentic Social Media",
        channel: "Fluxknight · Meta",
        status: reviewPosts.length ? "attention" : "live",
        href: "/dashboard/social",
        note: `${posts.length} posts · ${reviewPosts.length} in review/approval`,
        metrics: [
          { label: "Posts", value: posts.length },
          { label: "Review", value: reviewPosts.length },
          { label: "Published", value: posts.filter((post) => lower(post.status) === "published").length },
        ],
      },
    ],
    conversations: conversationItems,
    activity,
    attentionCount: followUps.length + reviewPosts.length,
  };
}

async function gencouvSnapshot(scope: AdminOrganizationScope): Promise<OrganizationOperationalSnapshot> {
  const admin = createAdminClient();
  const [{ data: leads }, { data: conversations }, { data: emails }, { data: enrollments }, notices] = await Promise.all([
    admin.from("gencouv_qualified_leads").select("id,full_name,email,company,quality_score,lifecycle_status,qualification_status,campaign_status,email_sequence_status,next_follow_up_at,reply_status,updated_at").eq("organization_id", scope.organizationId).order("updated_at", { ascending: false }).limit(500),
    admin.from("gencouv_support_conversations").select("id,customer_name,customer_email,status,last_intent,updated_at").eq("organization_id", scope.organizationId).order("updated_at", { ascending: false }).limit(200),
    admin.from("gencouv_email_messages").select("id,recipient_name,recipient_email,status,direction,subject,read_at,created_at,last_event_at").eq("organization_id", scope.organizationId).order("created_at", { ascending: false }).limit(300),
    admin.from("gencouv_campaign_enrollments").select("id,normalized_email,campaign_status,next_follow_up_at,reply_status,do_not_contact,last_event_at").eq("organization_id", scope.organizationId).order("updated_at", { ascending: false }).limit(300),
    notificationNotices(scope.organizationId),
  ]);

  const leadRows = leads || [];
  const conversationRows = conversations || [];
  const emailRows = emails || [];
  const enrollmentRows = enrollments || [];
  const followUps = enrollmentRows.filter((row) => Boolean(row.next_follow_up_at) && !row.do_not_contact && !["replied", "converted", "stopped"].some((state) => lower(row.reply_status || row.campaign_status).includes(state)));
  const qualified = leadRows.filter((lead) => lower(lead.qualification_status).includes("qualified") || Number(lead.quality_score || 0) >= 70);
  const inboundUnread = emailRows.filter((message) => lower(message.direction) === "inbound" && !message.read_at);

  const conversationItems: OrganizationOperationalItem[] = [
    ...conversationRows.map((conversation) => ({
      id: `support-${conversation.id}`,
      title: text(conversation.customer_name || conversation.customer_email, "Gencouv conversation"),
      meta: text(conversation.last_intent, "Gencouv support conversation"),
      label: text(conversation.status, "open"),
      href: "/dashboard/gencouv",
      tone: "conversation" as const,
    })),
    ...inboundUnread.map((message) => ({
      id: `email-${message.id}`,
      title: text(message.recipient_name || message.recipient_email, "Email reply"),
      meta: text(message.subject, "Inbound Gencouv email"),
      label: "unread",
      href: "/dashboard/gencouv",
      tone: "warning" as const,
    })),
  ].slice(0, 12);

  return {
    organizationName: scope.name,
    metrics: [
      { label: "Qualified leads", value: qualified.length, detail: "Validated Gencouv prospects", icon: "leads" },
      { label: "Conversations", value: conversationRows.length + inboundUnread.length, detail: "Support and inbound email activity", icon: "conversations" },
      { label: "Follow-ups", value: followUps.length, detail: "Campaign contacts due for nurture", icon: "followups" },
      { label: "Email activity", value: emailRows.length, detail: "Recent tracked email messages", icon: "qualified" },
    ],
    notices: [
      ...notices,
      ...inboundUnread.slice(0, Math.max(0, 4 - notices.length)).map((message) => ({
        title: "Gencouv email needs attention",
        detail: text(message.subject || message.recipient_email, "Unread inbound email"),
        href: "/dashboard/gencouv",
        type: "attention",
      })),
    ].slice(0, 4),
    agents: [
      {
        name: "Gencouv Support",
        role: "Client Support Agent",
        channel: "Gencouv · Web + Telegram",
        status: "live",
        href: "/dashboard/gencouv",
        note: `${conversationRows.length} support conversations · ${qualified.length} qualified leads`,
        metrics: [
          { label: "Conversations", value: conversationRows.length },
          { label: "Qualified", value: qualified.length },
          { label: "Follow-ups", value: followUps.length },
        ],
      },
      {
        name: "Email Automation",
        role: "Outbound Nurture",
        channel: "Gencouv · Resend",
        status: inboundUnread.length ? "attention" : "live",
        href: "/dashboard/gencouv",
        note: `${emailRows.length} tracked messages · ${inboundUnread.length} unread inbound`,
        metrics: [
          { label: "Messages", value: emailRows.length },
          { label: "Inbound", value: emailRows.filter((message) => lower(message.direction) === "inbound").length },
          { label: "Unread", value: inboundUnread.length },
        ],
      },
    ],
    conversations: conversationItems,
    activity: [
      ...conversationItems,
      ...leadRows.slice(0, 6).map((lead) => ({
        id: `lead-${lead.id}`,
        title: text(lead.full_name || lead.email, "Gencouv lead"),
        meta: [lead.company, lead.email].map((value) => text(value)).filter(Boolean).join(" · ") || "Qualified Gencouv lead",
        label: text(lead.qualification_status || lead.campaign_status, "qualified"),
        href: "/dashboard/gencouv",
        tone: "automation" as const,
      })),
    ].slice(0, 12),
    attentionCount: followUps.length + inboundUnread.length,
  };
}

async function tenantSnapshot(scope: AdminOrganizationScope): Promise<OrganizationOperationalSnapshot> {
  const admin = createAdminClient();
  const [{ data: leads }, { data: conversations }, notices] = await Promise.all([
    admin.from("crm_leads").select("id,customer_id,source,stage,score,summary,details,created_at,updated_at").eq("organization_id", scope.organizationId).order("updated_at", { ascending: false }).limit(300),
    admin.from("crm_conversations").select("id,customer_id,channel,status,started_at,updated_at,metadata").eq("organization_id", scope.organizationId).order("updated_at", { ascending: false }).limit(300),
    notificationNotices(scope.organizationId),
  ]);

  const leadRows = leads || [];
  const conversationRows = conversations || [];
  const followUps = leadRows.filter((lead) => lower(lead.stage).includes("follow") || Boolean(detailsValue(lead.details, "next_follow_up_at")));
  const qualified = leadRows.filter((lead) => lower(lead.stage).includes("qualified") || Number(lead.score || 0) >= 70);

  const items: OrganizationOperationalItem[] = conversationRows.slice(0, 12).map((conversation) => ({
    id: String(conversation.id),
    title: text(detailsValue(conversation.metadata, "customer_name"), "Client conversation"),
    meta: text(conversation.channel, "CRM") + " · " + text(conversation.status, "open"),
    label: text(conversation.status, "open"),
    href: "/dashboard/conversations",
    tone: "conversation",
  }));

  return {
    organizationName: scope.name,
    metrics: [
      { label: "Leads", value: leadRows.length, detail: "Leads in this tenant workspace", icon: "leads" },
      { label: "Conversations", value: conversationRows.length, detail: "Organization-scoped conversations", icon: "conversations" },
      { label: "Follow-ups", value: followUps.length, detail: "Leads requiring continued contact", icon: "followups" },
      { label: "Qualified leads", value: qualified.length, detail: "Higher-intent tenant leads", icon: "qualified" },
    ],
    notices,
    agents: [{
      name: "Workspace AI",
      role: "Organization Agent",
      channel: scope.name,
      status: "limited",
      href: "/dashboard/agents",
      note: "Showing only evidence stored for this tenant organization.",
      metrics: [
        { label: "Leads", value: leadRows.length },
        { label: "Conversations", value: conversationRows.length },
        { label: "Follow-ups", value: followUps.length },
      ],
    }],
    conversations: items,
    activity: items,
    attentionCount: followUps.length,
  };
}

export function emptyOrganizationOperationalSnapshot(organizationName: string): OrganizationOperationalSnapshot {
  return {
    organizationName,
    metrics: [
      { label: "Leads", value: 0, detail: "Live data temporarily unavailable", icon: "leads" },
      { label: "Conversations", value: 0, detail: "Live data temporarily unavailable", icon: "conversations" },
      { label: "Follow-ups", value: 0, detail: "Live data temporarily unavailable", icon: "followups" },
      { label: "Qualified leads", value: 0, detail: "Live data temporarily unavailable", icon: "qualified" },
    ],
    notices: [],
    agents: [{
      name: "AI workforce",
      role: "Organization agents",
      channel: organizationName,
      status: "limited",
      href: "/dashboard/agents",
      note: "Live operating data is temporarily unavailable. The workspace remains accessible.",
      metrics: [
        { label: "Leads", value: "—" },
        { label: "Conversations", value: "—" },
        { label: "Follow-ups", value: "—" },
      ],
    }],
    conversations: [],
    activity: [],
    attentionCount: 0,
    limitlessDashboard: undefined,
  };
}

export async function getOrganizationOperationalSnapshot(scope: AdminOrganizationScope, realEstateWorkspace = false) {
  if (realEstateWorkspace) return getRealEstateOperationalSnapshot(scope);
  if (scope.kind === "system" && scope.systemId === "limitless-realty") return getRealEstateOperationalSnapshot(scope);
  if (scope.kind === "system" && scope.systemId === "gencouv") return gencouvSnapshot(scope);
  if (scope.kind === "system" && scope.systemId === "fluxknight") return fluxknightSnapshot(scope);
  return tenantSnapshot(scope);
}
