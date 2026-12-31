import {supabaseRest} from "@/lib/supabase-server-rest";
import {parseBroadcastUpdate} from "@/lib/atlas/broadcast-input.mjs";
import {deliverAtlasCampaignPreview} from "@/lib/atlas/broadcast-delivery";

type Parsed = {kind:"capture"|"command"|"callback"|"campaign_command"|"campaign_callback"|"campaign_rejected"|"rejected";reason?:string;action?:string;id?:number;version?:number;value?:string;callbackId?:string;updateId?:number;sourceChat?:number;actor?:number;text?:string;mediaType?:string|null;mediaId?:string|null};

async function sendAdminMessage(token:string,adminId:string,text:string) {
  await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({chat_id:adminId,text}),signal:AbortSignal.timeout(3000),
  }).catch(()=>{});
}

export async function handleAtlasBroadcastUpdate(body:unknown,token:string) {
  if(process.env.GENCOUV_ATLAS_BROADCASTS_ENABLED!=="true") return false;
  const admin=process.env.GENCOUV_ATLAS_ADMIN_CHAT_ID || "",source=process.env.GENCOUV_ATLAS_REPORT_SOURCE_CHAT_ID || "";
  if(!/^[1-9][0-9]{0,15}$/.test(admin) || !Number.isSafeInteger(Number(admin))) return false;
  const sourceId=/^-?[1-9][0-9]{0,15}$/.test(source) && Number.isSafeInteger(Number(source)) ? Number(source) : null;
  const event=parseBroadcastUpdate(body,Number(admin),sourceId) as Parsed|null;
  if(!event) return false;
  if(event.kind==="rejected") {
    await sendAdminMessage(token,admin,`Atlas could not capture a tagged performance report: ${event.reason}. Please submit a supported single message.`);
    return true;
  }
  if(event.kind==="campaign_rejected") {
    await sendAdminMessage(token,admin,event.reason||"Campaigns support one photo only; albums and other attachments are not supported.");
    return true;
  }
  if(event.kind==="campaign_command") {
    const text=(event.text||"").trim();
    if(!text) {
      await sendAdminMessage(token,admin,"Usage: /campaign Your message here\n\nFor a photo campaign, attach one photo and put /campaign followed by the caption in the photo caption. Albums and other attachments are not supported. Atlas will preview the image, caption, and eligible audience before anything is sent.");
      return true;
    }
    const maxLength=event.mediaType==="photo"?650:3500;
    if(text.length>maxLength) {
      await sendAdminMessage(token,admin,event.mediaType==="photo"?"That photo campaign caption is too long. Please keep your caption under 650 characters so the preview, risk, and opt-out information fit within Telegram's photo-caption limit.":"That campaign is too long. Please keep the message under 3,500 characters so the risk and opt-out information fit.");
      return true;
    }
    const created=(await supabaseRest<{campaign_id:number;version:number}[]>("rpc/gencouv_atlas_capture_campaign",{
      method:"POST",body:JSON.stringify({p_update_id:event.updateId,p_actor:Number(admin),p_text:text,p_media_type:event.mediaType??null,p_media_file_id:event.mediaId??null}),
    }))[0];
    if(!created) {
      await sendAdminMessage(token,admin,"Atlas did not create a new campaign draft. This Telegram update may already have been handled; send /campaign again to create a fresh draft.");
      return true;
    }
    const previewSent=await deliverAtlasCampaignPreview(token,admin,created.campaign_id);
    if(!previewSent) await sendAdminMessage(token,admin,"The campaign draft was saved, but Atlas could not prepare its preview yet. It remains unsent.");
    return true;
  }
  const isCallback=event.kind==="callback" || event.kind==="campaign_callback";
  const answer=async(text:string)=>{
    const method=isCallback?"answerCallbackQuery":"sendMessage";
    const payload=isCallback?{callback_query_id:event.callbackId,text,show_alert:true}:{chat_id:admin,text};
    await fetch("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(3000)}).catch(()=>{});
  };
  if(event.kind==="campaign_callback") {
    const changed=await supabaseRest<boolean>("rpc/gencouv_atlas_campaign_control",{
      method:"POST",body:JSON.stringify({p_id:event.id,p_version:event.version,p_actor:Number(admin),p_action:event.action}),
    });
    await answer(changed ? (event.action==="approve"?"Campaign approved. Eligible deliveries are queued; opt-outs and the 24-hour cooldown are respected.":"Campaign cancelled.") : "This campaign action was not applied. Its preview may be outdated or already handled.");
    return true;
  }
  if(event.kind==="callback" && (event.action==="edit" || event.action==="schedule")) {
    await answer(event.action==="edit"?`Send /atlas_edit ${event.id} ${event.version} followed by a short note without numbers.`:`Send /atlas_schedule ${event.id} ${event.version} followed by a UTC time like 2026-12-31T12:00:00Z.`);
    return true;
  }
  if(event.kind==="capture") {
    await supabaseRest("rpc/gencouv_atlas_capture_report",{method:"POST",body:JSON.stringify({p_update_id:event.updateId,p_source_chat:event.sourceChat,p_actor:event.actor,p_text:event.text,p_media_type:event.mediaType,p_media_file_id:event.mediaId})});
    return true;
  }
  const changed=await supabaseRest<boolean>("rpc/gencouv_atlas_report_control",{method:"POST",body:JSON.stringify({p_id:event.id,p_version:event.version,p_actor:Number(admin),p_action:event.action,p_commentary:event.action==="edit"?event.value:null,p_scheduled_at:event.action==="schedule"?event.value:null})});
  await answer(changed ? (event.action==="approve"?"Approved. Eligible deliveries will run after the scheduled time.":event.action==="cancel"?"Broadcast cancelled.":"Draft updated. A new preview will be sent.") : "This action was not applied. The draft may have changed, expired, or already been handled.");
  return true;
}
