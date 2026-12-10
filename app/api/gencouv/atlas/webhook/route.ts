import { timingSafeEqual } from "node:crypto";
import { supabaseRest } from "@/lib/supabase-server-rest";
import { parseUpdate, reply } from "@/lib/atlas/conversation.mjs";
import { deliverAtlas } from "@/lib/atlas/delivery";
export const runtime = "nodejs";
export async function POST(request: Request) {
 const secret=process.env.GENCOUV_ATLAS_WEBHOOK_SECRET, token=process.env.GENCOUV_ATLAS_BOT_TOKEN;
 if(!secret||!token||process.env.GENCOUV_ATLAS_ENABLED!=="true") return Response.json({error:"Atlas disabled"},{status:503});
 const a=Buffer.from(secret),b=Buffer.from(request.headers.get("x-telegram-bot-api-secret-token")||"");
 if(a.length!==b.length||!timingSafeEqual(a,b)) return Response.json({error:"Unauthorized"},{status:401});
 try {
  const body=await request.text(); if(body.length>100000) return Response.json({error:"Payload too large"},{status:413});
  const update=parseUpdate(JSON.parse(body)); if(!update) return Response.json({ignored:true});
  const response=reply(update.input);
  const changes=response.changes as {consent?:boolean;interest?:string;stage?:string};
  await supabaseRest("rpc/gencouv_atlas_enqueue",{method:"POST",body:JSON.stringify({p_chat_id:update.chatId,p_name:update.name,p_source:update.source,p_update_id:update.updateId,p_consent:changes.consent??null,p_interest:changes.interest??null,p_stage:changes.stage??null,p_payload:{chat_id:update.chatId,text:response.text,reply_markup:{inline_keyboard:response.buttons}}})});
  if(update.callbackId) await fetch("https://api.telegram.org/bot"+token+"/answerCallbackQuery",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({callback_query_id:update.callbackId}),signal:AbortSignal.timeout(3000)}).catch(()=>{});
  await deliverAtlas(token,update.updateId);
  return Response.json({success:true});
 } catch {return Response.json({error:"Atlas processing failed"},{status:503});}
}
