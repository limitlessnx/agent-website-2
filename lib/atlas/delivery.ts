import { supabaseRest } from "@/lib/supabase-server-rest";
type Row = { update_id:number; chat_id:number; lease_at:string; payload:Record<string,unknown>; attempts:number };
export async function deliverAtlas(token:string, updateId:number|null=null,expectedChatId:number|null=null) {
 const rows=await supabaseRest<Row[]>("rpc/gencouv_atlas_claim",{method:"POST",body:JSON.stringify({p_update_id:updateId})});
 const row=rows[0]; if(!row || (expectedChatId!==null &&
  (Number(row.chat_id)!==expectedChatId || Number(row.payload?.chat_id)!==expectedChatId))) return false;
 let state="uncertain", delay=0;
 try {
  const send = async (method:string, payload:Record<string,unknown>) => {
   const result=await fetch("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});
   return {result,data:await result.json() as {ok?:boolean;error_code?:number;parameters?:{retry_after?:number}}};
  };
  const recordResult = (result:{result:Response;data:{ok?:boolean;error_code?:number;parameters?:{retry_after?:number}}}) => {
   const code=result.data.error_code;
   if(result.result.ok && result.data.ok===true) state="sent";
   else if(code===429 && row.attempts<5) {state="pending";delay=Math.max(60,result.data.parameters?.retry_after??60);}
   else if(result.data.ok===false && code && code<500) state="failed";
   return code;
  };
  const photo=typeof row.payload.photo === "string" ? row.payload.photo : null;
  const messagePayload={chat_id:row.payload.chat_id,text:row.payload.text,reply_markup:row.payload.reply_markup};
  let terminalErrorCode:number|undefined;
  if(photo) {
   const photoResult=await send("sendPhoto",{chat_id:row.payload.chat_id,photo});
   if(photoResult.result.ok && photoResult.data.ok===true) {
    terminalErrorCode=recordResult(await send("sendMessage",messagePayload));
   } else if(photoResult.data.ok===false) {
    // A definitive Bot API rejection of the optional photo must not block the welcome text.
    terminalErrorCode=recordResult(await send("sendMessage",messagePayload));
   } else {
    // A transport failure is ambiguous; avoid sending duplicate text if Telegram accepted the photo.
    state="uncertain";
   }
  } else {
   terminalErrorCode=recordResult(await send("sendMessage",messagePayload));
  }
  if(state==="failed" && terminalErrorCode===403) await supabaseRest("rpc/gencouv_atlas_mark_blocked",{method:"POST",body:JSON.stringify({p_chat_id:row.chat_id,p_lease_at:row.lease_at})});
 } catch { /* ambiguous transport outcome: do not blindly resend */ }
 await supabaseRest("gencouv_atlas_outbox?update_id=eq."+row.update_id+"&state=eq.sending",{method:"PATCH",body:JSON.stringify({state,next_attempt_at:new Date(Date.now()+delay*1000).toISOString(),sent_at:state==="sent"?new Date().toISOString():null})});
 return true;
}
