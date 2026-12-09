import PropertyVideoUploader from "@/app/dashboard/limitless/media/PropertyVideoUploader";
import Link from "next/link";
import { requireRealEstateAccess } from "@/lib/real-estate-access";
import { getProperties } from "@/lib/limitless-data";
import { createAdminClient } from "@/lib/supabase/admin";
import PropertyImageUploader from "@/app/dashboard/limitless/media/PropertyImageUploader";
export const dynamic="force-dynamic";
export default async function PropertyMediaPage() {
 const scope=await requireRealEstateAccess("catalog.read","portal");
 const canEditVideos = await requireRealEstateAccess("catalog.write","portal").then(writer => writer.organizationId === scope.organizationId, () => false);
 const [properties,assets]=await Promise.all([getProperties(250,scope.organizationId),createAdminClient().from("media_assets").select("id,property_id,file_name,mime_type").eq("organization_id",scope.organizationId).not("property_id","is",null).limit(1000)]);
 if(assets.error)throw assets.error;
 return <main className="portal-page"><header><p>{scope.name}</p><h1>Property Media</h1><Link href="/portal/real-estate/property-editor">Property Catalog</Link></header>{properties.map(p=><section className="portal-card" key={p.id}><h2>{p.title}</h2>{assets.data.filter(a=>a.property_id===p.id).map(a=><p key={a.id}>{a.file_name} · {a.mime_type}</p>)}<PropertyImageUploader propertyId={p.id} propertyTitle={p.title} imagesOnly existingLink={p.drive_photos_link} endpoint="/api/portal/real-estate/media"/>{canEditVideos ? <PropertyVideoUploader propertyId={p.id} surface="portal" /> : null}</section>)}</main>;
}
