import {supabaseRest} from "@/lib/supabase-server-rest";
const community="https://t.me/Tradewithgencouv";

export async function GET(request:Request) {
 const token=new URL(request.url).searchParams.get("token") || "";
 if(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) {
  await supabaseRest("rpc/gencouv_atlas_track_broadcast_click",{method:"POST",body:JSON.stringify({p_token:token})}).catch(()=>{});
 }
 return new Response(null,{status:302,headers:{Location:community,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
}
