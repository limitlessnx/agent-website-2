import PlatformControlCenter from "@/components/admin/PlatformControlCenter";
import { PageHeader, Button } from "@/components/ui/DashboardPrimitives";
import { getAdminControlCenter } from "@/lib/admin-control-center";
import { getAdminOrganizationContext } from "@/lib/admin-organization-context";
import FluxStudioLaunchCard from "@/components/admin/FluxStudioLaunchCard";
export const dynamic = "force-dynamic";
export default async function PlatformPage() {
  const [data, context] = await Promise.all([getAdminControlCenter().catch(() => null),getAdminOrganizationContext()]);
  const showFluxStudio = context.kind === "system" && context.id === "fluxknight";
  if (!data) return <main className="admin-page"><PageHeader title="Super Admin Control Center" /><p role="alert">Platform evidence could not be loaded. No health status can be established.</p><Button href="/dashboard/platform" variant="outline">Retry evidence</Button>{showFluxStudio ? <FluxStudioLaunchCard/> : null}</main>;
  return <PlatformControlCenter data={data} showFluxStudio={showFluxStudio} />;
}
