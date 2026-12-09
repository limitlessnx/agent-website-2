import PropertyVideoUploader from "@/app/dashboard/limitless/media/PropertyVideoUploader";
import Link from "next/link";
import { requireRealEstateAccess } from "@/lib/real-estate-access";
import { getProperties } from "@/lib/limitless-data";
import { listEstates } from "@/lib/real-estate-catalog";
import NewPropertyForm from "@/app/dashboard/limitless/properties/NewPropertyForm";
import PropertyImageUploader from "@/app/dashboard/limitless/media/PropertyImageUploader";
import ActionForm from "@/app/dashboard/real-estate/ActionForm";
import { savePropertyAction } from "../property-actions";
import "@/app/dashboard/real-estate/real-estate.css";
export const dynamic="force-dynamic";

export default async function PropertiesPage() {
 const scope=await requireRealEstateAccess("catalog.read","portal");
 const canEditVideos = await requireRealEstateAccess("catalog.write","portal").then(writer => writer.organizationId === scope.organizationId, () => false);
 const [properties,estates]=await Promise.all([getProperties(250,scope.organizationId),listEstates(scope.organizationId)]);
 return <main className="portal-page real-estate-page"><header><p>{scope.name}</p><h1>Property Catalog</h1><p>Create listings, manage prices, images and videos, and link approved estate knowledge.</p><Link href="/portal/real-estate/properties">Estate assignments</Link></header>
 <section id="new-property" className="portal-card"><h2>Add property</h2><NewPropertyForm videoSurface={canEditVideos ? "portal" : null} estates={estates} endpoint="/api/portal/real-estate/properties" estateHref="/portal/real-estate/estates#new-estate"/></section>
 {properties.map(p=><details key={p.id} className="portal-card"><summary>{p.title} · {p.status}</summary><ActionForm action={savePropertyAction} label="Save property"><input type="hidden" name="property_id" value={p.id}/><label>Title<input name="title" defaultValue={p.title} required/></label><label>Price<input name="price" defaultValue={p.price}/></label><label>Area<input name="location_area" defaultValue={p.location_area}/></label><label>City<input name="location_city" defaultValue={p.location_city}/></label><label>Type<input name="type" defaultValue={p.type}/></label><label>Status<select name="status" defaultValue={p.status}><option value="active">Active</option><option value="inactive">Inactive</option><option value="sold">Sold</option></select></label><label>Brochure link<input name="drive_brochure_link" defaultValue={p.drive_brochure_link}/></label><label>Features<textarea name="features" defaultValue={p.features}/></label><label>Description<textarea name="description" defaultValue={p.description}/></label></ActionForm><PropertyImageUploader propertyId={p.id} propertyTitle={p.title} imagesOnly existingLink={p.drive_photos_link} endpoint="/api/portal/real-estate/media"/>{canEditVideos ? <PropertyVideoUploader propertyId={p.id} surface="portal" /> : null}<ActionForm action={savePropertyAction} label="Delete property"><input type="hidden" name="property_id" value={p.id}/><input type="hidden" name="operation" value="delete"/><label>Confirm deletion<select name="confirm_delete" defaultValue="no"><option value="no">Keep property</option><option value="yes">Permanently delete property</option></select></label></ActionForm></details>)}
 {!properties.length?<p>No listings yet. Add your first property above.</p>:null}</main>;
}
