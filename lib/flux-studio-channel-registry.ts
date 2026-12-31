import "server-only";
import { getHomeStudioActor } from "@/lib/flux-studio-home";
import { supabaseServerRequest } from "@/lib/supabase-server-rest";
import { parseChannelProfile, type ChannelProfile } from "@/lib/flux-studio-channel-profile";
export type ChannelDraft=ChannelProfile&{id:string;created_at:string};
const FIELDS="id,name,handle,creative_brief,weekly_target,target_duration_minutes,monthly_budget_cents,created_at";
export function registryEnabled(){return process.env.VERCEL_ENV==="production"&&process.env.FLUX_STUDIO_CHANNEL_REGISTRY_ENABLED==="true";}
async function actor(){
  const session=await getHomeStudioActor();
  if(!session)throw Error("Denied");
  const workspace=await supabaseServerRequest<Array<{enabled:boolean}>>("flux_studio_workspaces?organization_id=eq."+encodeURIComponent(session.organizationId)+"&select=enabled&limit=1");
  if(!workspace[0]?.enabled)throw Error("Unavailable");
  return session;
}
export async function readChannelDrafts(){
  const session=await actor();
  if(!registryEnabled())return {enabled:false as const,drafts:[] as ChannelDraft[]};
  const drafts=await supabaseServerRequest<ChannelDraft[]>("flux_studio_channel_drafts?organization_id=eq."+encodeURIComponent(session.organizationId)+"&select="+FIELDS+"&order=created_at.asc&limit=100");
  return {enabled:true as const,drafts};
}
export async function createChannelDraft(input:Record<string,unknown>){
  if(!registryEnabled())throw Error("Registry disabled");
  const session=await actor();
  const profile=parseChannelProfile(input,process.env.FLUX_STUDIO_YOUTUBE_HANDLE);
  const rows=await supabaseServerRequest<Array<{id:string}>>("flux_studio_channel_drafts?select=id",{
    method:"POST",body:JSON.stringify({...profile,organization_id:session.organizationId,created_by:session.userId})
  });
  if(rows.length!==1||!rows[0].id)throw Error("Draft not saved");
  return rows[0].id;
}
