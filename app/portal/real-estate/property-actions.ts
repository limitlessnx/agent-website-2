"use server";
import { revalidatePath } from "next/cache";
import { requireRealEstateAccess } from "@/lib/real-estate-access";
import { updateProperty, deleteProperty } from "@/lib/limitless-data";
import { normalizePropertyPrice } from "@/lib/limitless-property-write";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionResult } from "@/app/dashboard/real-estate/ActionForm";

export async function savePropertyAction(_previous:ActionResult, form:FormData):Promise<ActionResult> {
 try {
  const scope=await requireRealEstateAccess("catalog.write","portal");
  const id=String(form.get("property_id")||"");
  const {data,error}=await createAdminClient().from("properties").select("id").eq("id",id).eq("organization_id",scope.organizationId).maybeSingle();
  if(error)throw error;if(!data)throw new Error("Property not found in this organization.");
  if(form.get("operation")==="delete") {
   if(form.get("confirm_delete")!=="yes")throw new Error("Confirm property deletion first.");
   await deleteProperty(id,scope.organizationId);
  } else {
   const title=String(form.get("title")||"").trim();if(!title)throw new Error("Property title is required.");
   const status=String(form.get("status")||"");if(!["active","inactive","sold"].includes(status))throw new Error("Choose a valid property status.");
   const price=normalizePropertyPrice(form.get("price"));
   await updateProperty(id,{title,status,price:price===null?undefined:String(price),location_area:String(form.get("location_area")||""),location_city:String(form.get("location_city")||""),type:String(form.get("type")||""),drive_brochure_link:String(form.get("drive_brochure_link")||""),features:String(form.get("features")||""),description:String(form.get("description")||"")},scope.organizationId);
  }
  revalidatePath("/portal/real-estate","layout");revalidatePath("/portal");
  return {ok:true,message:form.get("operation")==="delete"?"Property deleted.":"Property updated."};
 }catch(error){return {ok:false,message:error instanceof Error?error.message:"Property change failed."};}
}
