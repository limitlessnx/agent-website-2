import { NextResponse } from "next/server";
import { getClientSession } from "@/lib/client-auth";
import { getFluxStudioOverview } from "@/lib/flux-studio";
import { createYouTubeAuthorization, youtubeConfig } from "@/lib/flux-studio-youtube";

// POST avoids starting a consent flow from a link prefetch.
export async function POST(request: Request) {
  const url=new URL(request.url);
  const back=()=>NextResponse.redirect(new URL("/portal/flux-studio?youtube=unavailable",url.origin),303);
  try {
    // Reject cross-origin form submissions before creating OAuth state.
    if(request.headers.get("origin")!==url.origin || new URL(youtubeConfig().callback).origin!==url.origin) return new NextResponse("Unavailable",{status:403});
    const session=await getClientSession();
    if(!session || session.isAdminPreview || (await getFluxStudioOverview()).state!=="ready") return back();
    const auth=createYouTubeAuthorization(session.organizationId,session.userId);
    const response=NextResponse.redirect(auth.url,303);
    const opts={httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax" as const,maxAge:600,path:"/api/flux-studio/youtube"};
    response.cookies.set("flux_studio_youtube_state",auth.state,opts);
    response.cookies.set("flux_studio_youtube_pkce",auth.verifier,opts);
    return response;
  } catch { return back(); }
}
