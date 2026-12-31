import { timingSafeEqual } from "node:crypto";
import { supabaseRest } from "@/lib/supabase-server-rest";
import { parseUpdate, reply, isComplexQuestion } from "@/lib/atlas/conversation.mjs";
import { deliverAtlas } from "@/lib/atlas/delivery";
import { handleAtlasBroadcastUpdate } from "@/lib/atlas/broadcast-input";
import { parseMembershipUpdate } from "@/lib/atlas/membership.mjs";
import { classifyAtlasQuestion } from "@/lib/atlas/ai-routing";
import { validateAtlasGuide, guideSteps } from "@/lib/atlas/guide-validation.mjs";
export const runtime = "nodejs";
export const maxDuration = 30;
export async function POST(request: Request) {
 const secret=process.env.GENCOUV_ATLAS_WEBHOOK_SECRET, token=process.env.GENCOUV_ATLAS_BOT_TOKEN;
 const mode=process.env.GENCOUV_ATLAS_MODE;
 if(!secret||!token||process.env.GENCOUV_ATLAS_ENABLED!=="true"||(mode!=="pilot"&&mode!=="onboarding"&&mode!=="live")) return Response.json({error:"Atlas disabled"},{status:503});
 const a=Buffer.from(secret),b=Buffer.from(request.headers.get("x-telegram-bot-api-secret-token")||"");
 if(a.length!==b.length||!timingSafeEqual(a,b)) return Response.json({error:"Unauthorized"},{status:401});
 try {
  const body=await request.text(); if(body.length>100000) return Response.json({error:"Payload too large"},{status:413});
  const incoming=JSON.parse(body);
  if(mode==="pilot"){
   const ids=(process.env.GENCOUV_ATLAS_PILOT_CHAT_IDS||"").split(",").map(id=>id.trim());
   if(ids.length>5||ids.some(id=>!(/^[1-9]\d{0,15}$/.test(id))||!Number.isSafeInteger(Number(id)))) return Response.json({ignored:true});
   const update=parseUpdate(incoming);
   if(!update||!ids.includes(String(update.chatId))) return Response.json({ignored:true});
   // Telegram can execute one Bot API method in the authenticated webhook reply.
   // Pilot never writes subscriber/consent state, calls AI, or touches delivery queues.
   const answer=reply(update.input);
   // Pilot is stateless, but it must still expose the same safe navigation links
   // as live mode. Only callback actions are excluded from pilot transport.
   const keyboard=answer.buttons.map(row=>row.filter(button=>"callback_data" in button || ("url" in button && /^https:\/\//.test(button.url)))).filter(row=>row.length);
   return Response.json({method:"sendMessage",chat_id:update.chatId,
    text:"[Private Atlas pilot · no changes saved]\n\n"+answer.text,
    reply_markup:{inline_keyboard:keyboard},link_preview_options:{is_disabled:true}});
  }
  const isOnboarding = mode === "onboarding";
  if(isOnboarding){
   const allowed = process.env.GENCOUV_ATLAS_PILOT_CHAT_IDS ?? "";
   const input = parseUpdate(incoming);
   if(!/^[1-9]\d{0,15}$/.test(allowed) || !input || String(input.chatId)!==allowed ||
      input.callbackId || !["start","/menu","/onboarding","/fees","/subscribe","/stop"].includes(input.input)){
    return Response.json({ignored:true});
   }
  }
  const community=process.env.GENCOUV_ATLAS_COMMUNITY_CHAT_ID || "";
  if (!isOnboarding && /^-?[1-9][0-9]{0,15}$/.test(community) && Number.isSafeInteger(Number(community))) {
   const membership=parseMembershipUpdate(incoming,Number(community));
   if(membership) {
    await supabaseRest("rpc/gencouv_atlas_record_membership",{method:"POST",body:JSON.stringify({p_chat_id:membership.chatId,p_update_id:membership.updateId,p_is_member:membership.isMember,p_did_join:membership.didJoin,p_event_at:membership.eventAt})});
    return Response.json({success:true});
   }
  }
  if(!isOnboarding && await handleAtlasBroadcastUpdate(incoming,token)) return Response.json({success:true});
  const update=parseUpdate(incoming); if(!update) return Response.json({ignored:true});
  if (isOnboarding) {
   const command = update.input.replace(/^\//, "");
   const response = command === "start" || command === "menu"
     ? {text:"Private Atlas check. Try /onboarding, /fees, /subscribe or /stop. No recurring messages will be sent during this check.",changes:{}}
     : command === "onboarding"
       ? {text:"Your onboarding test has started. No broker account, subscription or payment action was taken.",changes:{stage:"onboarding_started"}}
       : command === "subscribe"
         ? {text:"Your opt-in was recorded for this private test. No recurring messages will be sent.",changes:{consent:true}}
         : reply(command === "stop" ? "/stop" : command);
   const changes = response.changes as {consent?:boolean;stage?:string};
   await supabaseRest("rpc/gencouv_atlas_enqueue",{method:"POST",body:JSON.stringify({
    p_chat_id:update.chatId,p_name:null,p_source:null,p_update_id:update.updateId,
    p_consent:changes.consent??null,p_interest:null,p_stage:changes.stage??null,p_event:null,
    p_username:null,p_action:command==="stop"?"unsubscribe":command==="menu"?"start":command,p_preference:null,
    p_payload:{chat_id:update.chatId,text:response.text},
   })});
   await deliverAtlas(token,update.updateId,update.chatId);
   return Response.json({success:true});
  }
  let memory = update.input === "start" || update.input === "/menu"
   ? (await supabaseRest<{stage:string;interest:string|null}[]>("gencouv_atlas_subscribers?select=stage,interest&chat_id=eq."+update.chatId+"&limit=1"))[0] ?? null
   : null;
  let response=reply(update.input,memory);
  if(process.env.GENCOUV_ATLAS_AI_ENABLED==="true" && (response.needsAi || isComplexQuestion(update.input)) && !update.callbackId && Object.keys(response.changes).length===0) {
   if(!memory) memory=(await supabaseRest<{stage:string;interest:string|null}[]>("gencouv_atlas_subscribers?select=stage,interest&chat_id=eq."+update.chatId+"&limit=1").catch(()=>[]))[0] ?? null;
   const result=await classifyAtlasQuestion(update.input,update.updateId,update.chatId,memory?.interest ?? null);
   if(result) {
    const selected=result.intents.length>1?result.intents.filter(intent=>intent!=="question"):result.intents;
    const answers=(selected.length?selected:["question"]).map(intent=>reply(intent));
    const openings={direct:"Here’s what to know.",reassuring:"I can help with that.",curious:"Let’s take these one at a time."};
    response={...answers[0],text:[openings[result.opening],...answers.map(answer=>answer.text)].join("\n\n"),changes:{}};
   }
  }
  if(process.env.GENCOUV_ATLAS_EDITABLE_GUIDES_ENABLED==="true" && guideSteps.includes(update.input)) {
   const guide=(await supabaseRest<{instruction:string;media_url:string|null}[]>("gencouv_atlas_guides?select=instruction,media_url&step=eq."+encodeURIComponent(update.input)+"&limit=1").catch(()=>[]))[0];
   const media=guide?.media_url || "";
   if(guide && validateAtlasGuide(update.input,guide.instruction,media)) {
    response={...response,text:response.text+(guide.instruction?"\n\n"+guide.instruction:"")+"\n\nNever send passwords, one-time codes or identity documents through Telegram.",buttons:media?[[{text:"Official instructional media",url:media}],...response.buttons]:response.buttons};
   }
  }
  const changes=response.changes as {consent?:boolean;interest?:string;stage?:string;event?:string;preference?:string};
  const actions=new Set(["start","strategies","nexus","ironclad","onboarding","register","account","funding","connect","connected","subscribe","unsubscribe","preferences","pref_standard","pref_performance","performance","support","request_bot","request_mentorship","menu:main","menu:systems","menu:results","menu:starter","menu:support"]);
  const action=changes.consent===false?"unsubscribe":changes.preference==="performance_only"?"pref_performance":actions.has(update.input)?update.input:"question";
  const welcomePayload = update.input === "start"
   ? {photo:process.env.GENCOUV_ATLAS_WELCOME_IMAGE_URL || "https://fluxknight.space/assets/atlas-welcome.png", text:response.text, reply_markup:{inline_keyboard:response.buttons}}
   : {text:response.text,reply_markup:{inline_keyboard:response.buttons}};
  await supabaseRest("rpc/gencouv_atlas_enqueue",{method:"POST",body:JSON.stringify({p_chat_id:update.chatId,p_name:update.name,p_source:update.source,p_update_id:update.updateId,p_consent:changes.consent??null,p_interest:changes.interest??null,p_stage:changes.stage??null,p_event:changes.event??null,p_username:update.username,p_action:action,p_preference:changes.preference??null,p_payload:{chat_id:update.chatId,...welcomePayload}})});
  if(update.callbackId) await fetch("https://api.telegram.org/bot"+token+"/answerCallbackQuery",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({callback_query_id:update.callbackId}),signal:AbortSignal.timeout(3000)}).catch(()=>{});
  await deliverAtlas(token,update.updateId);
  return Response.json({success:true});
 } catch {return Response.json({error:"Atlas processing failed"},{status:503});}
}
