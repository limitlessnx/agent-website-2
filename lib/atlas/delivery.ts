import { supabaseRest } from "@/lib/supabase-server-rest";
type Row = { update_id:number; chat_id:number; lease_at:string; payload:Record<string,unknown>; attempts:number };
export async function deliverAtlas(token:string, updateId:number|null=null,expectedChatId:number|null=null) {
 const rows=await supabaseRest<Row[]>("rpc/gencouv_atlas_claim",{method:"POST",body:JSON.stringify({p_update_id:updateId})});
 const row=rows[0]; if(!row || (expectedChatId!==null &&
  (Number(row.chat_id)!==expectedChatId || Number(row.payload?.chat_id)!==expectedChatId))) return false;
 let state="uncertain", delay=0;
 try {
  const result=await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(row.payload),signal:AbortSignal.timeout(10000)});
  const data=await result.json() as {ok?:boolean;error_code?:number;parameters?:{retry_after?:number}};
  if(result.ok && data.ok===true) state="sent";
  else if(data.error_code===429 && row.attempts<5) {state="pending";delay=Math.max(60,data.parameters?.retry_after??60);}
  else if(data.ok===false && data.error_code && data.error_code<500) {
   state="failed";
   if(data.error_code===403) await supabaseRest("rpc/gencouv_atlas_mark_blocked",{method:"POST",body:JSON.stringify({p_chat_id:row.chat_id,p_lease_at:row.lease_at})});
  }
 } catch { /* ambiguous transport outcome: do not blindly resend */ }
 await supabaseRest("gencouv_atlas_outbox?update_id=eq."+row.update_id+"&state=eq.sending",{method:"PATCH",body:JSON.stringify({state,next_attempt_at:new Date(Date.now()+delay*1000).toISOString(),sent_at:state==="sent"?new Date().toISOString():null})});
 return true;
}
