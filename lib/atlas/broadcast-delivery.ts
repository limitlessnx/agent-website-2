import {supabaseRest} from "@/lib/supabase-server-rest";

type Report = {id:number;version:number;original_text:string;commentary:string;media_type:"photo"|"video"|null;media_file_id:string|null;scheduled_at:string;broadcast_kind:"performance"|"campaign"};
type Delivery = {id:number;chat_id:number;attempts:number;lease_at:string;click_token:string};
type Authorization = {authorized:boolean;original_text:string;commentary:string;media_type:"photo"|"video"|null;media_file_id:string|null;interest:string|null;source_received_at:string|null;broadcast_kind:"performance"|"campaign"};
const risk="Copy trading can result in significant or total capital loss. Past performance does not guarantee future results.";
function content(original:string,commentary:string,interest:string|null,sourceReceivedAt:string|null=null,broadcastKind:"performance"|"campaign"="performance") {
  if(broadcastKind==="campaign") return [original,risk,"Send /stop to stop recurring messages."].filter(Boolean).join("\n\n");
  const greeting=interest==="nexus"?"For your Nexus interest:":interest==="ironclad"?"For your Ironclad interest:":"Gencouv performance update:";
  const recap=sourceReceivedAt?`Friday recap of report received ${new Date(sourceReceivedAt).toISOString().slice(0,10)} (UTC).`:"";
  return [recap,greeting,original,commentary,risk,"Send /stop to stop recurring updates."].filter(Boolean).join("\n\n");
}
function messagePayload(chatId:string|number,text:string,mediaType:"photo"|"video"|null,fileId:string|null,keyboard?:unknown) {
  const common={chat_id:chatId,...(keyboard?{reply_markup:keyboard}:{})};
  if(mediaType && fileId) return {method:mediaType==="photo"?"sendPhoto":"sendVideo",body:{...common,[mediaType]:fileId,caption:text}};
  return {method:"sendMessage",body:{...common,text}};
}
async function send(token:string,payload:{method:string;body:object}) {
  const result=await fetch("https://api.telegram.org/bot"+token+"/"+payload.method,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload.body),signal:AbortSignal.timeout(10000)});
  const data=await result.json() as {ok?:boolean;error_code?:number;parameters?:{retry_after?:number}};
  return {result,data};
}

export async function deliverAtlasReportPreview(token:string,adminId:string) {
  if(!/^[1-9][0-9]{0,15}$/.test(adminId) || !Number.isSafeInteger(Number(adminId))) return false;
  const report=(await supabaseRest<Report[]>("rpc/gencouv_atlas_claim_report_preview",{method:"POST",body:"{}"}))[0];
  if(!report) return false;
  const buttons={inline_keyboard:[[{text:"Approve and send",callback_data:`atlas:approve:${report.id}:${report.version}`}],[{text:"Edit note",callback_data:`atlas:edit:${report.id}:${report.version}`},{text:"Regenerate",callback_data:`atlas:regenerate:${report.id}:${report.version}`}],[{text:"Schedule",callback_data:`atlas:schedule:${report.id}:${report.version}`},{text:"Cancel",callback_data:`atlas:cancel:${report.id}:${report.version}`}]]};
  const text=`Preview #${report.id}, version ${report.version}\nScheduled: ${report.scheduled_at}\nVariants add a tracked link; Friday reuse may occur.\n\n`+content(report.original_text,report.commentary,null);
  let state="uncertain";
  try {
    const {result,data}=await send(token,messagePayload(adminId,text,report.media_type,report.media_file_id,buttons));
    if(result.ok&&data.ok===true) state="sent";
    else if(data.error_code===429) state="pending";
    else if(data.ok===false&&data.error_code&&data.error_code<500) state="failed";
  } catch { /* An accepted preview must not be blindly resent. */ }
  await supabaseRest(`gencouv_atlas_reports?id=eq.${report.id}&version=eq.${report.version}&preview_state=eq.sending`,{method:"PATCH",body:JSON.stringify({preview_state:state})});
  return true;
}

export async function deliverAtlasCampaignPreview(token:string,adminId:string,campaignId?:number) {
  if(!/^[1-9][0-9]{0,15}$/.test(adminId) || !Number.isSafeInteger(Number(adminId))) return false;
  const body=campaignId===undefined?"{}":JSON.stringify({p_id:campaignId});
  const report=(await supabaseRest<Report[]>("rpc/gencouv_atlas_claim_campaign_preview",{method:"POST",body}))[0];
  if(!report) return false;
  const audience=(await supabaseRest<{eligible_count:number|string}[]>("rpc/gencouv_atlas_campaign_audience_count",{method:"POST",body:"{}"}))[0];
  const buttons={inline_keyboard:[[{text:"Approve & queue",callback_data:`atlas_campaign:approve:${report.id}:${report.version}`}],[{text:"Cancel",callback_data:`atlas_campaign:cancel:${report.id}:${report.version}`}]]};
  const text=`Campaign preview #${report.id}, version ${report.version}\nEligible Atlas audience: ${audience?.eligible_count??0}\nOnly opted-in, non-blocked users are included. /stop and the 24-hour delivery cooldown are enforced.\n\n`+content(report.original_text,"",null,null,"campaign");
  let state="uncertain";
  try {
    const {result,data}=await send(token,messagePayload(adminId,text,report.media_type,report.media_file_id,buttons));
    if(result.ok&&data.ok===true) state="sent";
    else if(data.error_code===429) state="pending";
    else if(data.ok===false&&data.error_code&&data.error_code<500) state="failed";
  } catch { /* An accepted preview must not be blindly resent. */ }
  await supabaseRest(`gencouv_atlas_reports?id=eq.${report.id}&version=eq.${report.version}&preview_state=eq.sending`,{method:"PATCH",body:JSON.stringify({preview_state:state})});
  return true;
}

export async function deliverAtlasBroadcast(token:string) {
  const row=(await supabaseRest<Delivery[]>("rpc/gencouv_atlas_claim_broadcast",{method:"POST",body:"{}"}))[0];
  if(!row) return false;
  const auth=(await supabaseRest<Authorization[]>("rpc/gencouv_atlas_authorize_broadcast",{method:"POST",body:JSON.stringify({p_id:row.id})}))[0];
  if(!auth?.authorized) {
    await supabaseRest(`gencouv_atlas_broadcast_deliveries?id=eq.${row.id}&state=eq.sending`,{method:"PATCH",body:JSON.stringify({state:"pending",next_attempt_at:new Date(Date.now()+3600000).toISOString()})});
    return true;
  }
  let state="uncertain",delay=0;
  try {
    const trackedUrl="https://fluxknight.space/api/gencouv/atlas/click?token="+encodeURIComponent(row.click_token);
    const keyboard={inline_keyboard:[[{text:"Join Gencouv community",url:trackedUrl}]]};
    const text=content(auth.original_text,auth.commentary,auth.interest,auth.source_received_at,auth.broadcast_kind);
    const {result,data}=await send(token,messagePayload(row.chat_id,text,auth.media_type,auth.media_file_id,keyboard));
    if(result.ok&&data.ok===true) state="sent";
    else if(data.error_code===429&&row.attempts<5) {state="pending";delay=Math.max(60,data.parameters?.retry_after??60);}
    else if(data.ok===false&&data.error_code&&data.error_code<500) {
      state="failed";
      if(data.error_code===403) await supabaseRest("rpc/gencouv_atlas_mark_blocked",{method:"POST",body:JSON.stringify({p_chat_id:row.chat_id,p_lease_at:row.lease_at})});
    }
  } catch { /* A transport failure has an uncertain provider outcome. */ }
  await supabaseRest(`gencouv_atlas_broadcast_deliveries?id=eq.${row.id}&state=eq.sending`,{method:"PATCH",body:JSON.stringify({state,next_attempt_at:new Date(Date.now()+delay*1000).toISOString(),sent_at:state==="sent"?new Date().toISOString():null})});
  return true;
}

export async function deliverAtlasBroadcastSummary(token:string,adminId:string) {
  if(!/^[1-9][0-9]{0,15}$/.test(adminId) || !Number.isSafeInteger(Number(adminId))) return false;
  const report=(await supabaseRest<Report[]>("rpc/gencouv_atlas_claim_broadcast_summary",{method:"POST",body:"{}"}))[0];
  if(!report) return false;
  const totals=await supabaseRest<{recipients:number;accepted:number;failed:number;uncertain:number;skipped:number;clicked_links:number;joins_after_acceptance:number}>("rpc/gencouv_atlas_broadcast_summary",{method:"POST",body:JSON.stringify({p_id:report.id})});
  const label=report.broadcast_kind==="campaign"?"Campaign":"Broadcast";
  const text=`${label} #${report.id} summary\nRecipients queued: ${totals.recipients}\nTelegram API accepted: ${totals.accepted}\nFailures: ${totals.failed}\nUncertain: ${totals.uncertain}\nSkipped: ${totals.skipped}\nRecipient links clicked so far: ${totals.clicked_links}\nConfirmed joins observed after acceptance: ${totals.joins_after_acceptance} (not necessarily caused by this broadcast)\nAPI acceptance does not mean a message was read.`;
  let state="uncertain";
  try {
    const {result,data}=await send(token,messagePayload(adminId,text,null,null));
    if(result.ok&&data.ok===true) state="sent";
    else if(data.error_code===429) state="pending";
    else if(data.ok===false&&data.error_code&&data.error_code<500) state="failed";
  } catch { /* Delivery outcome is ambiguous. */ }
  await supabaseRest(`gencouv_atlas_reports?id=eq.${report.id}&summary_state=eq.sending`,{method:"PATCH",body:JSON.stringify({summary_state:state})});
  return true;
}
