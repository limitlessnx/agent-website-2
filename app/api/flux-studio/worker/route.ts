import { createHash, timingSafeEqual } from "node:crypto";
import { supabaseServerRequest } from "@/lib/supabase-server-rest";
import { NextResponse } from "next/server";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const limit=96*1024;
function reply(body:unknown,status=200){return NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});}
async function readBody(request:Request){
  if(!request.body) throw Error("Missing body");
  const reader=request.body.getReader(); const decoder=new TextDecoder("utf-8",{fatal:true}); let size=0,raw="";
  try {
    for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw Error("Too large");}raw+=decoder.decode(value,{stream:true});}
    raw+=decoder.decode();const data=JSON.parse(raw);
    if(!data||typeof data!=="object"||Array.isArray(data))throw Error("Invalid body");
    return data as Record<string,unknown>;
  } finally {reader.releaseLock();}
}
export async function POST(request:Request){
  const org=process.env.FLUX_STUDIO_WORKER_ORG_ID||"", expected=process.env.FLUX_STUDIO_WORKER_TOKEN_SHA256||"";
  if(process.env.FLUX_STUDIO_WORKER_ENABLED!=="true"||!uuid.test(org)||!/^[0-9a-f]{64}$/.test(expected))return reply({error:"Worker unavailable"},503);
  const auth=request.headers.get("authorization")||"";
  if(!/^Bearer [A-Za-z0-9_-]{43,128}$/.test(auth))return reply({error:"Unauthorized"},401);
  const actual=createHash("sha256").update(auth.slice(7)).digest();
  if(!timingSafeEqual(actual,Buffer.from(expected,"hex")))return reply({error:"Unauthorized"},401);
  let data:Record<string,unknown>;
  try{data=await readBody(request);}catch{return reply({error:"Invalid request"},400);}
  // Organization identity comes only from the server-side credential mapping.
  if(data.action==="claim"){
    try{return reply(await supabaseServerRequest("rpc/flux_studio_worker_claim",{method:"POST",body:JSON.stringify({p_org:org})}));}
    catch{return reply({error:"Claim unavailable"},409);}
  }
  const {action,production_id,lease_id,progress,receipt}=data;
  if((action!=="heartbeat"&&action!=="fail"&&action!=="submit")||typeof production_id!=="string"||!uuid.test(production_id)||typeof lease_id!=="string"||!uuid.test(lease_id))return reply({error:"Invalid request"},400);
  if(action==="heartbeat"&&(typeof progress!=="number"||!Number.isInteger(progress)||progress<0||progress>99))return reply({error:"Invalid progress"},400);
  if(action==="submit"&&(!receipt||typeof receipt!=="object"||Array.isArray(receipt)))return reply({error:"Invalid receipt"},400);
  try{
    return reply(await supabaseServerRequest("rpc/flux_studio_worker_report",{method:"POST",body:JSON.stringify({p_org:org,p_production:production_id,p_lease:lease_id,p_action:action,p_progress:action==="heartbeat"?progress:null,p_receipt:action==="submit"?receipt:null})}));
  }catch{return reply({error:"Report rejected"},409);}
}
