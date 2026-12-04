import { NextResponse } from "next/server";
import { getHomeStudioOverview } from "@/lib/flux-studio-home";
import { createYouTubeAuthorization, youtubeConfig } from "@/lib/flux-studio-youtube";

// POST avoids starting a consent flow from a link prefetch.
export async function POST(request: Request) {
  const url=new URL(request.url);
  const back=()=>NextResponse.redirect(new URL("/dashboard/flux-studio?youtube=unavailable",url.origin),303);
  try {
    // Reject cross-origin form submissions before creating OAuth state.
    if(request.headers.get("origin")!==url.origin || new URL(youtubeConfig().callback).origin!==url.origin) return new NextResponse("Unavailable",{status:403});
    const studio=await getHomeStudioOverview();
    if(studio.state!=="ready" || youtubeConfig().orgId!==studio.actor.organizationId) return back();
    const form=await request.formData();
    const requested=form.get("purpose");
    if(requested!==null && requested!=="upload" && requested!=="analytics") return back();
    if(requested==="analytics" && !studio.youtubeVerified) return back();
    const auth=createYouTubeAuthorization(studio.actor.organizationId,studio.actor.userId,requested==="analytics"?"analytics":"upload");
    const response=NextResponse.redirect(auth.url,303);
    const opts={httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax" as const,maxAge:600,path:"/api/flux-studio/youtube"};
    response.cookies.set("flux_studio_youtube_state",auth.state,opts);
    response.cookies.set("flux_studio_youtube_pkce",auth.verifier,opts);
    return response;
  } catch { return back(); }
}
