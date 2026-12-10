import { supabaseRest } from "@/lib/supabase-server-rest";

type Notification = {update_id:number; chat_id:number; event_kind:keyof typeof messages; attempts:number};
const messages = {
  onboarding_started: "A prospect requested onboarding.",
  funded_reported: "A customer reported funding their broker account. This is not independently verified.",
  connected_reported: "A customer reported connecting a strategy. This is not independently verified.",
  human_requested: "A customer requested human assistance.",
  mentorship_requested: "A prospect requested mentorship.",
  bot_requested: "A prospect requested information about purchasing the trading bot.",
};

/** Claim once; ambiguous provider outcomes require human review, not automatic retry. */
export async function deliverAtlasAdminNotification(token:string, adminId:string) {
  if (!/^[1-9][0-9]{0,15}$/.test(adminId) || !Number.isSafeInteger(Number(adminId))) return false;
  const rows = await supabaseRest<Notification[]>("rpc/gencouv_atlas_claim_admin_notification", {method:"POST",body:"{}"});
  const row = rows[0];
  if (!row) return false;
  let state = "uncertain", delay = 0;
  try {
    const response = await fetch("https://api.telegram.org/bot"+token+"/sendMessage", {
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({chat_id:adminId,text:messages[row.event_kind]+" Telegram user ID: "+row.chat_id}),
      signal:AbortSignal.timeout(10000),
    });
    const data = await response.json() as {ok?:boolean;error_code?:number;parameters?:{retry_after?:number}};
    if (response.ok && data.ok === true) state = "sent";
    else if (data.error_code === 429 && row.attempts < 5) {state = "pending"; delay = Math.max(60,data.parameters?.retry_after ?? 60);}
    else if (data.ok === false && data.error_code && data.error_code < 500) state = "failed";
  } catch { /* The provider may have accepted the request. */ }
  await supabaseRest("gencouv_atlas_admin_notifications?update_id=eq."+row.update_id+"&state=eq.sending", {
    method:"PATCH",body:JSON.stringify({state,next_attempt_at:new Date(Date.now()+delay*1000).toISOString(),sent_at:state==="sent"?new Date().toISOString():null}),
  });
  return true;
}
