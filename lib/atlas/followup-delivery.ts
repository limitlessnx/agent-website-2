import { supabaseRest } from "@/lib/supabase-server-rest";
import { followupText } from "@/lib/atlas/followup-text.mjs";

type Row = {id:number;chat_id:number;kind:string;attempts:number;lease_at:string};
type Authorization = {authorized:boolean;stage:string|null;interest:string|null;community_status:string|null};

export async function deliverAtlasFollowup(token:string) {
  const rows=await supabaseRest<Row[]>("rpc/gencouv_atlas_claim_followup",{method:"POST",body:"{}"});
  const row=rows[0]; if(!row) return false;
  const auth=(await supabaseRest<Authorization[]>("rpc/gencouv_atlas_authorize_followup",{method:"POST",body:JSON.stringify({p_id:row.id})}))[0];
  if (!auth?.authorized) {
    await supabaseRest("gencouv_atlas_followups?id=eq."+row.id+"&state=eq.sending",{method:"PATCH",body:JSON.stringify({state:"pending",next_attempt_at:new Date(Date.now()+3600000).toISOString()})});
    return true;
  }
  let state="uncertain",delay=0;
  try {
    const result=await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:row.chat_id,text:followupText(row.kind,auth.stage,auth.interest,auth.community_status || "unknown")}),signal:AbortSignal.timeout(10000)});
    const data=await result.json() as {ok?:boolean;error_code?:number;parameters?:{retry_after?:number}};
    if(result.ok&&data.ok===true) state="sent";
    else if(data.error_code===429&&row.attempts<5) {state="pending";delay=Math.max(60,data.parameters?.retry_after??60);}
    else if(data.ok===false&&data.error_code&&data.error_code<500) {
      state="failed";
      if(data.error_code===403) await supabaseRest("rpc/gencouv_atlas_mark_blocked",{method:"POST",body:JSON.stringify({p_chat_id:row.chat_id,p_lease_at:row.lease_at})});
    }
  } catch { /* The provider may have accepted the message. */ }
  await supabaseRest("gencouv_atlas_followups?id=eq."+row.id+"&state=eq.sending",{method:"PATCH",body:JSON.stringify({state,next_attempt_at:new Date(Date.now()+delay*1000).toISOString(),sent_at:state==="sent"?new Date().toISOString():null})});
  return true;
}
