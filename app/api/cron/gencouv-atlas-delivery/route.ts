import { timingSafeEqual } from "node:crypto";
import { deliverAtlas } from "@/lib/atlas/delivery";
import { supabaseRest } from "@/lib/supabase-server-rest";
export const runtime="nodejs";
export const maxDuration=60;
export async function GET(request:Request) {
 const secret=process.env.GENCOUV_ATLAS_WORKER_SECRET,token=process.env.GENCOUV_ATLAS_BOT_TOKEN;
 if(!secret||!token||process.env.GENCOUV_ATLAS_ENABLED!=="true") return Response.json({error:"Disabled"},{status:503});
 const a=Buffer.from("Bearer "+secret),b=Buffer.from(request.headers.get("authorization")||"");
 if(a.length!==b.length||!timingSafeEqual(a,b)) return Response.json({error:"Unauthorized"},{status:401});
 try {
  await supabaseRest("gencouv_atlas_outbox?state=eq.sending&lease_at=lt."+encodeURIComponent(new Date(Date.now()-120000).toISOString()),{method:"PATCH",body:JSON.stringify({state:"uncertain"})});
  let count=0; while(count<4&&await deliverAtlas(token)) count++;
  return Response.json({processed:count});
 } catch {return Response.json({error:"Delivery worker failed"},{status:503});}
}
