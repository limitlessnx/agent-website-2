import {supabaseRest} from "@/lib/supabase-server-rest";
type Alert={id:number;queue_name:string;entry_id:number;issue:"failed"|"uncertain";attempts:number};
export async function deliverAtlasAlert(token:string,adminId:string) {
 if(!/^[1-9][0-9]{0,15}$/.test(adminId) || !Number.isSafeInteger(Number(adminId)))return false;
 const row=(await supabaseRest<Alert[]>("rpc/gencouv_atlas_claim_alert",{method:"POST",body:"{}"}))[0];if(!row)return false;
 let state="uncertain",delay=0;
 try {
  const response=await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:adminId,text:`Atlas needs attention: ${row.queue_name} item ${row.entry_id} is ${row.issue}. Investigate before retrying; uncertain outcomes may already have been accepted.`}),signal:AbortSignal.timeout(10000)});
  const data=await response.json() as {ok?:boolean;error_code?:number;parameters?:{retry_after?:number}};
  if(response.ok&&data.ok===true)state="sent";
  else if(data.error_code===429&&row.attempts<5){state="pending";delay=Math.max(60,data.parameters?.retry_after??60);}
  else if(data.ok===false&&data.error_code&&data.error_code<500)state="failed";
 } catch {/* The alert itself may have been accepted. */}
 await supabaseRest(`gencouv_atlas_operational_alerts?id=eq.${row.id}&state=eq.sending`,{method:"PATCH",body:JSON.stringify({state,next_attempt_at:new Date(Date.now()+delay*1000).toISOString(),sent_at:state==="sent"?new Date().toISOString():null})});
 return true;
}
