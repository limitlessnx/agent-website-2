import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isVerifiedPlatformAdmin } from "@/lib/platform-admin-access";
import { getAdminOrganizationContext } from "@/lib/admin-organization-context";
import { supabaseServerRequest } from "@/lib/supabase-server-rest";

export async function getHomeStudioActor() {
  const context=await getAdminOrganizationContext();
  if(context.kind!=="system" || context.id!=="fluxknight") return null;
  const client=await createClient();
  const {data,error}=await client.auth.getUser();
  if(error || !data.user || !(await isVerifiedPlatformAdmin(data.user))) return null;
  const orgs=await supabaseServerRequest<Array<{id:string;slug:string;status:string}>>("organizations?slug=eq.fluxknight&status=eq.active&select=id,slug,status&limit=2");
  if(orgs.length!==1 || orgs[0].slug!=="fluxknight" || orgs[0].status!=="active") return null;
  return {organizationId:orgs[0].id,userId:data.user.id,email:data.user.email!};
}

export async function getHomeStudioOverview() {
  const actor=await getHomeStudioActor();
  if(!actor) return {state:"denied" as const};
  const scope="organization_id=eq."+encodeURIComponent(actor.organizationId);
  const rows=await supabaseServerRequest<Array<{channel_name:string;enabled:boolean;drive_folder_id:string|null}>>("flux_studio_workspaces?"+scope+"&select=channel_name,enabled,drive_folder_id&limit=1");
  const workspace=rows[0];
  if(!workspace?.enabled) return {state:"disabled" as const};
  const [productions,assets,integrations,analyticsIntegrations]=await Promise.all([
    supabaseServerRequest<Array<{id:string;title:string;series:string;release_date:string;duration_seconds:number;status:string}>>("flux_studio_productions?"+scope+"&select=id,title,series,release_date,duration_seconds,status&order=release_date.asc,id.asc&limit=100"),
    supabaseServerRequest<Array<{id:string;production_id:string;kind:string;attempt:number;size_bytes:number}>>("flux_studio_assets?"+scope+"&select=id,production_id,kind,attempt,size_bytes&order=created_at.desc,id.asc&limit=500"),
    supabaseServerRequest<Array<{status:string;configuration:{channel_handle?:string;channel_title?:string;channel_id?:string;access?:string}}>>("organization_integrations?"+scope+"&provider=eq.flux_studio_youtube&select=status,configuration&limit=1"),
    supabaseServerRequest<Array<{status:string;configuration:{channel_id?:string;access?:string}}>>("organization_integrations?"+scope+"&provider=eq.flux_studio_youtube_analytics&select=status,configuration&limit=1")
  ]);
  const ids=new Set(productions.map(p=>p.id));
  const integration=integrations[0];
  const analytics=analyticsIntegrations[0];
  const youtubeVerified=Boolean(integration?.configuration?.access==="upload" && integration?.configuration?.channel_id && integration?.configuration?.channel_handle===process.env.FLUX_STUDIO_YOUTUBE_HANDLE && ["configured","connected"].includes(integration.status));
  const analyticsVerified=Boolean(youtubeVerified && analytics?.configuration?.access==="analytics_readonly" && analytics?.configuration?.channel_id===integration?.configuration?.channel_id && ["configured","connected"].includes(analytics.status));
  return {state:"ready" as const, actor, channel:workspace.channel_name,driveConfigured:Boolean(workspace.drive_folder_id),productions,assets:assets.filter(a=>ids.has(a.production_id)),youtubeChannelId:integration?.configuration?.channel_id||"",youtubeVerified,analyticsVerified};
}
