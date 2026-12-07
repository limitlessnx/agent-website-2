import { NextResponse } from "next/server";
import { createChannelDraft,registryEnabled } from "@/lib/flux-studio-channel-registry";
const ORIGIN="https://fluxknight.space";
function back(result:string){return NextResponse.redirect(new URL("/dashboard/flux-studio/channels?result="+result,ORIGIN),303);}
export async function POST(request:Request){
  if(!registryEnabled()||new URL(request.url).origin!==ORIGIN||request.headers.get("origin")!==ORIGIN)return new NextResponse("Unavailable",{status:403});
  if(!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))return new NextResponse("Invalid form",{status:415});
  try{
    const raw=await request.text();
    if(raw.length>24000)return new NextResponse("Invalid form",{status:413});
    const data=new URLSearchParams(raw);
    const budget=data.get("monthly_budget_cents");
    await createChannelDraft({
      name:data.get("name"),handle:data.get("handle"),creative_brief:data.get("creative_brief"),
      weekly_target:Number(data.get("weekly_target")),target_duration_minutes:Number(data.get("target_duration_minutes")),
      monthly_budget_cents:budget===null||budget.trim()===""?null:Number(budget)
    });
    return back("saved");
  }catch{return back("not-saved");}
}
