import { NextRequest,NextResponse } from "next/server";
import { requireRealEstateAccess } from "@/lib/real-estate-access";
import { updateEnrollment } from "@/lib/followup-control";
import { assertFluxFeatureAccess } from "@/lib/flux-credits";

export async function PATCH(request:NextRequest){
 try {
  const scope=await requireRealEstateAccess("followups.write","portal");
  const body=await request.json();
  if(!body.action||['customer_id','sequence_id','step_id','reason'].some(key=>!String(body[key]||'').trim())||!Object.hasOwn(body,'property_id')) return NextResponse.json({error:"Exact customer, sequence, step, property, action and reason are required."},{status:400});
  if(['resume','retry','reschedule'].includes(String(body.action)))await assertFluxFeatureAccess(scope.organizationId,"follow_ups");
  const rows=await updateEnrollment({organizationId:scope.organizationId,customerId:String(body.customer_id),propertyId:body.property_id===null?null:String(body.property_id),sequenceId:String(body.sequence_id),stepId:String(body.step_id),action:String(body.action),reason:String(body.reason),actor:scope.actorId,scheduledAt:body.scheduled_at?String(body.scheduled_at):undefined});
  if(!rows.length)return NextResponse.json({error:"The exact follow-up was not found in this organization."},{status:404});
  return NextResponse.json({ok:true,enrollment:rows[0]});
 }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Follow-up update failed."},{status:400});}
}
