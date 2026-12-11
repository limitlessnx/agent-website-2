import {supabaseRest} from "@/lib/supabase-server-rest";
import {parseBroadcastUpdate} from "@/lib/atlas/broadcast-input.mjs";

type Parsed = {kind:"capture"|"command"|"callback"|"rejected";reason?:string;action?:string;id?:number;version?:number;value?:string;callbackId?:string;updateId?:number;sourceChat?:number;actor?:number;text?:string;mediaType?:string|null;mediaId?:string|null};

export async function handleAtlasBroadcastUpdate(body:unknown,token:string) {
  if(process.env.GENCOUV_ATLAS_BROADCASTS_ENABLED!=="true") return false;
  const admin=process.env.GENCOUV_ATLAS_ADMIN_CHAT_ID || "",source=process.env.GENCOUV_ATLAS_REPORT_SOURCE_CHAT_ID || "";
  if(!/^[1-9][0-9]{0,15}$/.test(admin) || !Number.isSafeInteger(Number(admin))) return false;
  const sourceId=/^-?[1-9][0-9]{0,15}$/.test(source) && Number.isSafeInteger(Number(source)) ? Number(source) : null;
  const event=parseBroadcastUpdate(body,Number(admin),sourceId) as Parsed|null;
  if(!event) return false;
  if(event.kind==="rejected") {
    await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:admin,text:`Atlas could not capture a tagged performance report: ${event.reason}. Please submit a supported single message.`}),signal:AbortSignal.timeout(3000)}).catch(()=>{});
    return true;
  }
  if(event.kind==="capture") {
    await supabaseRest("rpc/gencouv_atlas_capture_report",{method:"POST",body:JSON.stringify({p_update_id:event.updateId,p_source_chat:event.sourceChat,p_actor:event.actor,p_text:event.text,p_media_type:event.mediaType,p_media_file_id:event.mediaId})});
    return true;
  }
  const answer=async(text:string)=>{
    const method=event.kind==="callback"?"answerCallbackQuery":"sendMessage";
    const payload=event.kind==="callback"?{callback_query_id:event.callbackId,text,show_alert:true}:{chat_id:admin,text};
    await fetch("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(3000)}).catch(()=>{});
  };
  if(event.kind==="callback" && (event.action==="edit" || event.action==="schedule")) {
    await answer(event.action==="edit"?`Send /atlas_edit ${event.id} ${event.version} followed by a short note without numbers.`:`Send /atlas_schedule ${event.id} ${event.version} followed by a UTC time like 2026-12-31T12:00:00Z.`);
    return true;
  }
  let commentary:string|null=null,scheduled:string|null=null;
  if(event.action==="edit") {
    commentary=event.value || "";
    if(commentary.length>100 || /[0-9%]/.test(commentary)) {await answer("Use a note of at most 100 characters without figures. The original report remains unchanged.");return true;}
  }
  if(event.action==="schedule") {
    scheduled=event.value || "";
    if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(scheduled) || !Number.isFinite(Date.parse(scheduled))) {await answer("Use a UTC time in the requested format.");return true;}
  }
  const changed=await supabaseRest<boolean>("rpc/gencouv_atlas_report_control",{method:"POST",body:JSON.stringify({p_id:event.id,p_version:event.version,p_actor:Number(admin),p_action:event.action,p_commentary:commentary,p_scheduled_at:scheduled})});
  await answer(changed ? (event.action==="approve"?"Approved. Eligible deliveries will run after the scheduled time.":event.action==="cancel"?"Broadcast cancelled.":"Draft updated. A new preview will be sent.") : "This action was not applied. The draft may have changed, expired, or already been handled.");
  return true;
}
