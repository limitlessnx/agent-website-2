import DashboardHomeExperience from "@/components/admin/DashboardHomeExperience";
import { getRealEstateOperationalSnapshot } from "@/lib/admin-organization-data";
import { requireRealEstateAccess } from "@/lib/real-estate-access";
import { getClientSession } from "@/lib/client-auth";
import { getPortalCapabilities } from "@/lib/portal-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { realEstateWorkspacePaths } from "@/lib/real-estate-workspace";
import { redirect } from "next/navigation";

/** The tenant home uses the reference renderer, never a second dashboard design. */
export default async function RealEstateTenantHome() {
  const session = await getClientSession();
  if (!session) redirect("/account/login");
  const scope = await requireRealEstateAccess("catalog.read", "portal");
  const capabilities = await getPortalCapabilities(session);
  const paths = realEstateWorkspacePaths("portal");
  const appointments = session.isAdminPreview || capabilities.permissions.some(key => ["appointments.view", "appointments.manage"].includes(key));
  const [snapshot, binding] = await Promise.all([
    getRealEstateOperationalSnapshot(scope, { financial: capabilities.billing, appointments, customerAudience: true }),
    createAdminClient().from("whatsapp_twilio_bindings").select("status").eq("organization_id", scope.organizationId).maybeSingle(),
  ]);
  const mapHref = (href: string) => {
    const routes: Record<string, string> = {
      "/dashboard/limitless/payments/installments": `${paths.payments}/installments`,
      "/dashboard/limitless/payments": paths.payments,
      "/dashboard/limitless/properties": paths.propertyEditor,
      "/dashboard/limitless/appointments": paths.inspections,
      "/dashboard/limitless/followups": paths.followups,
      "/dashboard/limitless/leads": paths.leads,
      "/dashboard/agents/maia": paths.maia,
      "/dashboard/social": paths.social,
      "/dashboard/activity": paths.activity,
    };
    return routes[href] || "/portal/notifications";
  };
  const agents = snapshot.agents.map(agent => ({ ...agent, href: mapHref(agent.href),
    ...(agent.name === "Maia" ? { status: binding.error || binding.data?.status !== "connected" ? "limited" as const : agent.status } : {}),
  }));
  if (!agents.some(agent => agent.name === "Flux Social")) agents.push({ name: "Flux Social", role: "Real Estate Content Editor", channel: scope.name, status: "limited", href: paths.social, note: "Configure your business's own social connection before scheduling posts.", metrics: [{ label: "Recent posts", value: "—" }, { label: "In review", value: "—" }, { label: "Recent published", value: "—" }] });
  return <main className="admin-page dashboard-v3-home" data-real-estate-reference-home>
    <DashboardHomeExperience name={scope.name} workspaceName={scope.name} surface="portal"
      health={binding.error || binding.data?.status !== "connected" ? "Attention" : "Operational"}
      metrics={snapshot.metrics} notices={snapshot.notices.map(item => ({ ...item, href: mapHref(item.href) }))}
      agents={agents} activity={snapshot.activity.map(item => ({ ...item, href: mapHref(item.href) }))}
      conversations={snapshot.conversations.map(item => ({ ...item, href: mapHref(item.href) }))}
      limitlessDashboard={snapshot.limitlessDashboard} realEstateWorkspace />
  </main>;
}
