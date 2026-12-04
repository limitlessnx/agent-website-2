import { NextRequest, NextResponse } from "next/server";
import { getHomeStudioOverview } from "@/lib/flux-studio-home";
import { createAdminClient } from "@/lib/supabase/admin";
import { exchangeAndVerifyYouTube, verifiedYouTubePurpose, youtubeConfig } from "@/lib/flux-studio-youtube";

function finish(request:NextRequest, result:string) {
  const response=NextResponse.redirect(new URL("/dashboard/flux-studio?youtube="+result, request.url),303);
  for(const name of ["flux_studio_youtube_state","flux_studio_youtube_pkce"]) response.cookies.set(name,"",{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",maxAge:0,path:"/api/flux-studio/youtube"});
  response.headers.set("Referrer-Policy","no-referrer");
  response.headers.set("Cache-Control","no-store");
  return response;
}
export async function GET(request:NextRequest) {
  try {
    if(request.nextUrl.origin !== new URL(youtubeConfig().callback).origin) return new NextResponse("Unavailable",{status:403});
    const studio=await getHomeStudioOverview();
    if(studio.state!=="ready" || youtubeConfig().orgId!==studio.actor.organizationId) return finish(request,"unavailable");
    const session=studio.actor;
    const code=request.nextUrl.searchParams.get("code")||"";
    const state=request.nextUrl.searchParams.get("state")||"";
    const cookie=request.cookies.get("flux_studio_youtube_state")?.value||"";
    const verifier=request.cookies.get("flux_studio_youtube_pkce")?.value||"";
    const purpose=verifiedYouTubePurpose(state,cookie,session.organizationId,session.userId);
    if(!code || !purpose || (purpose==="analytics" && !studio.youtubeVerified)) return finish(request,"cancelled");
    const channel=await exchangeAndVerifyYouTube(code,verifier,purpose);
    if(purpose==="analytics" && channel.channelId!==studio.youtubeChannelId) return finish(request,"failed");
    const current=await getHomeStudioOverview();
    if(current.state!=="ready" || current.actor.userId!==session.userId || current.actor.organizationId!==session.organizationId) return finish(request,"unavailable");
    const admin=createAdminClient();
    if(purpose==="analytics" && (!current.youtubeVerified || current.youtubeChannelId!==channel.channelId)) return finish(request,"unavailable");
    const provider=purpose==="analytics"?"flux_studio_youtube_analytics":"flux_studio_youtube";
    const {data: existing,error: findError}=await admin.from("organization_integrations").select("id").eq("organization_id",session.organizationId).eq("provider",provider).maybeSingle();
    if(findError) throw findError;
    let id=existing?.id;
    if(!id) {
      const {data,error}=await admin.from("organization_integrations").insert({organization_id:session.organizationId,provider,display_name:purpose==="analytics"?"Flux Studio YouTube Analytics":"Flux Studio YouTube",status:"disconnected",configuration:{},health:{state:"disconnected"}}).select("id").single();
      if(error || !data) throw new Error("Integration unavailable");
      id=data.id;
    }
    const configuration=purpose==="analytics"?{channel_id:channel.channelId,channel_handle:channel.handle,access:"analytics_readonly"}:{channel_id:channel.channelId,channel_title:channel.title,channel_handle:channel.handle,access:"upload",upload_authorized:true,publishing_enabled:false,automated_publishing_enabled:false};
    const {data:receipt,error}=await (admin as any).rpc("upsert_integration_credentials",{p_integration_id:id,p_credentials:{refresh_token:channel.refreshToken,scope:channel.scope},p_configuration:configuration,p_actor_email:session.email});
    if(error || receipt?.ok!==true) throw new Error("Credential storage unavailable");
    return finish(request,purpose==="analytics"?"analytics_connected":"connected");
  } catch { return finish(request,"failed"); }
}
