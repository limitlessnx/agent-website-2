import { NextRequest, NextResponse } from "next/server";
import { requireRealEstateAccess } from "@/lib/real-estate-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { uploadPublicMedia, addPropertyImageUrl } from "@/lib/supabase-media";

export async function POST(request:NextRequest) {
 try {
  const scope=await requireRealEstateAccess("catalog.write","portal");
  const form=await request.formData(),id=String(form.get("property_id")||"");
  const {data,error}=await createAdminClient().from("properties").select("id").eq("id",id).eq("organization_id",scope.organizationId).maybeSingle();
  if(error)throw error;if(!data)return NextResponse.json({error:"Property not found in this organization."},{status:404});
  const file=form.get("property_media");if(!(file instanceof File)||!file.size)return NextResponse.json({error:"Select property media."},{status:400});
  const result=await uploadPublicMedia(file,{organizationKey:scope.slug,organizationId:scope.organizationId,propertyId:id,channel:"whatsapp"});
  if(result.mediaType==="image")await addPropertyImageUrl(id,result.url,scope.organizationId);
  return NextResponse.json({url:result.url,mediaType:result.mediaType});
 } catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Upload failed."},{status:400});}
}
