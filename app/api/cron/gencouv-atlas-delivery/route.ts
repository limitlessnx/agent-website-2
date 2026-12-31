import { timingSafeEqual } from "node:crypto";
import { deliverAtlas } from "@/lib/atlas/delivery";
import { deliverAtlasAdminNotification } from "@/lib/atlas/admin-delivery";
import { deliverAtlasFollowup } from "@/lib/atlas/followup-delivery";
import { deliverAtlasReportPreview, deliverAtlasCampaignPreview, deliverAtlasBroadcast, deliverAtlasBroadcastSummary } from "@/lib/atlas/broadcast-delivery";
import { deliverAtlasAlert } from "@/lib/atlas/alert-delivery";
import { supabaseRest } from "@/lib/supabase-server-rest";
export const runtime="nodejs";
export const maxDuration=60;
export async function GET(request:Request) {
 const secret=process.env.GENCOUV_ATLAS_WORKER_SECRET,token=process.env.GENCOUV_ATLAS_BOT_TOKEN;
 if(!secret||!token||process.env.GENCOUV_ATLAS_ENABLED!=="true"||process.env.GENCOUV_ATLAS_MODE!=="live") return Response.json({error:"Disabled"},{status:503});
 const a=Buffer.from("Bearer "+secret),b=Buffer.from(request.headers.get("authorization")||"");
 if(a.length!==b.length||!timingSafeEqual(a,b)) return Response.json({error:"Unauthorized"},{status:401});
 try {
  const deadline=Date.now()+35000;
  await supabaseRest("gencouv_atlas_operational_alerts?state=eq.sending&lease_at=lt."+encodeURIComponent(new Date(Date.now()-120000).toISOString()),{method:"PATCH",body:JSON.stringify({state:"uncertain"})});
  await supabaseRest("rpc/gencouv_atlas_collect_alerts",{method:"POST",body:"{}"});
  await supabaseRest("gencouv_atlas_outbox?state=eq.sending&lease_at=lt."+encodeURIComponent(new Date(Date.now()-120000).toISOString()),{method:"PATCH",body:JSON.stringify({state:"uncertain"})});
  await supabaseRest("gencouv_atlas_admin_notifications?state=eq.sending&lease_at=lt."+encodeURIComponent(new Date(Date.now()-120000).toISOString()),{method:"PATCH",body:JSON.stringify({state:"uncertain"})});
  let count=0; if(await deliverAtlas(token)) count++;
  let notifications=0; const adminId=process.env.GENCOUV_ATLAS_ADMIN_CHAT_ID || "";
  if(Date.now()<deadline && await deliverAtlasAdminNotification(token,adminId)) notifications++;
  let alerts=0;if(Date.now()<deadline && await deliverAtlasAlert(token,adminId))alerts++;
  let followups=0;
  if(process.env.GENCOUV_ATLAS_FOLLOWUPS_ENABLED==="true") {
   await supabaseRest("gencouv_atlas_followups?state=eq.sending&lease_at=lt."+encodeURIComponent(new Date(Date.now()-120000).toISOString()),{method:"PATCH",body:JSON.stringify({state:"uncertain"})});
   await supabaseRest("rpc/gencouv_atlas_reconcile_followups",{method:"POST",body:"{}"});
   await supabaseRest("rpc/gencouv_atlas_schedule_followups",{method:"POST",body:"{}"});
   if(Date.now()<deadline && await deliverAtlasFollowup(token)) followups++;
  }
  let previews=0,campaignPreviews=0,broadcasts=0,summaries=0;
  if(process.env.GENCOUV_ATLAS_BROADCASTS_ENABLED==="true") {
   await supabaseRest("gencouv_atlas_reports?preview_state=eq.sending&preview_lease_at=lt."+encodeURIComponent(new Date(Date.now()-120000).toISOString()),{method:"PATCH",body:JSON.stringify({preview_state:"uncertain"})});
   await supabaseRest("gencouv_atlas_broadcast_deliveries?state=eq.sending&lease_at=lt."+encodeURIComponent(new Date(Date.now()-120000).toISOString()),{method:"PATCH",body:JSON.stringify({state:"uncertain"})});
   await supabaseRest("gencouv_atlas_reports?summary_state=eq.sending&summary_lease_at=lt."+encodeURIComponent(new Date(Date.now()-120000).toISOString()),{method:"PATCH",body:JSON.stringify({summary_state:"uncertain"})});
   await supabaseRest("rpc/gencouv_atlas_reconcile_broadcasts",{method:"POST",body:"{}"});
   if(process.env.GENCOUV_ATLAS_FRIDAY_ENABLED==="true") await supabaseRest("rpc/gencouv_atlas_schedule_friday",{method:"POST",body:"{}"});
   if(Date.now()<deadline && await deliverAtlasReportPreview(token,adminId)) previews++;
   if(Date.now()<deadline && await deliverAtlasCampaignPreview(token,adminId)) campaignPreviews++;
   while(Date.now()<deadline && broadcasts<80 && await deliverAtlasBroadcast(token)) {
    broadcasts++;
    // Stay below Telegram's general broadcast rate while preserving worker time.
    if(Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,100));
   }
   if(Date.now()<deadline && await deliverAtlasBroadcastSummary(token,adminId)) summaries++;
  }
  return Response.json({processed:count,notifications,alerts,followups,previews,campaignPreviews,broadcasts,summaries});
 } catch {return Response.json({error:"Delivery worker failed"},{status:503});}
}
