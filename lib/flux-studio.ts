import { getClientSession } from "@/lib/client-auth";
import { getOrganizationAccessContext } from "@/lib/organization-membership";
import { supabaseServerRequest } from "@/lib/supabase-server-rest";

type Workspace = { channel_name: string; enabled: boolean; drive_folder_id: string | null };
type Production = { id: string; title: string; series: string; release_date: string; duration_seconds: number; status: string };
type Asset = { id: string; production_id: string; kind: string; attempt: number; size_bytes: number };
export type StudioOverview =
  | { state: "denied" | "disabled" | "unavailable" }
  | { state: "ready"; channel: string; driveConfigured: boolean; productions: Production[]; assets: Asset[] };

export async function getFluxStudioOverview(): Promise<StudioOverview> {
  try {
    const session = await getClientSession();
    if (!session || session.isAdminPreview) return { state: "denied" };
    const access = await getOrganizationAccessContext(session.organizationId, session.userId);
    // Pilot: explicit owner only. Do not trust the signed cookie's cached role.
    if (!access.roles.includes("owner")) return { state: "denied" };
    const scope = "organization_id=eq." + encodeURIComponent(session.organizationId);
    const org = await supabaseServerRequest<Array<{status:string}>>(
      "organizations?id=eq." + encodeURIComponent(session.organizationId) + "&select=status&limit=1"
    );
    if (org[0]?.status !== "active") return { state: "denied" };
    const rows = await supabaseServerRequest<Workspace[]>(
      "flux_studio_workspaces?" + scope + "&enabled=eq.true&select=channel_name,enabled,drive_folder_id&limit=1"
    );
    const workspace = rows[0];
    if (!workspace?.enabled) return { state: "disabled" };
    const [productions, assets] = await Promise.all([
      supabaseServerRequest<Production[]>("flux_studio_productions?" + scope + "&select=id,title,series,release_date,duration_seconds,status&order=release_date.asc,id.asc&limit=100"),
      supabaseServerRequest<Asset[]>("flux_studio_assets?" + scope + "&select=id,production_id,kind,attempt,size_bytes&order=created_at.desc,id.asc&limit=500"),
    ]);
    // No credentials, Drive IDs, or backend error strings returned to the browser.
    const visible = new Set(productions.map(p => p.id));
    return { state: "ready", channel: workspace.channel_name, driveConfigured: Boolean(workspace.drive_folder_id), productions, assets: assets.filter(a => visible.has(a.production_id)) };
  } catch {
    return { state: "unavailable" };
  }
}
