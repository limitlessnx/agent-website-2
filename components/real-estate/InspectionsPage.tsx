import { attentionPage, listInspectionsToConfirm } from "@/lib/real-estate-attention";
import { INSPECTION_REVIEW_STATES } from "@/lib/real-estate-attention-policy";
import Link from "next/link";
import { realEstateWorkspacePaths } from "@/lib/real-estate-workspace";
import { requireRealEstateAccess } from "@/lib/real-estate-access";
import { inspectionConfirmationDeliveryLabel } from "@/lib/real-estate-confirmation-delivery.mjs";
import { formatInspectionConfirmationPreview } from "@/lib/real-estate-confirmation-preview.mjs";
import { listRealEstateInspections, loadRealEstateInspection } from "@/lib/real-estate-inspections";
import { createAdminClient } from "@/lib/supabase/admin";
import ActionForm from "@/app/dashboard/real-estate/ActionForm";
import { approveInspectionAction,changeInspectionAction } from "@/app/dashboard/real-estate/inspection-actions";
import "@/app/dashboard/real-estate/real-estate.css";
export const dynamic="force-dynamic";
export default async function Inspections({ surface = "dashboard", searchParams }: { surface?: "dashboard" | "portal"; searchParams?: Promise<{ attention?: string; page?: string; inspection?: string }> } = {}){
 const paths=realEstateWorkspacePaths(surface);

 const scope=await requireRealEstateAccess("appointments.read", surface);
 const params=await searchParams;
 const requestedId=params?.inspection;
 const validId=typeof requestedId==="string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestedId);
 const confirmOnly=!requestedId && params?.attention==="confirm";
 const page=attentionPage(params?.page);
 const size=25;
 const {rows: inspections,count,error}=await (requestedId
   ? (validId ? loadRealEstateInspection(scope.organizationId,requestedId).then(row=>({rows:[row],count:1})) : Promise.reject(new Error("Invalid inspection ID.")))
   : confirmOnly
   ? listInspectionsToConfirm(scope.organizationId,page,size)
   : listRealEstateInspections({organizationId:scope.organizationId,limit:200}).then(rows=>({rows,count:rows.length})))
   .then(result=>({...result,error:""}))
   .catch(()=>({rows:[],count:0,error:requestedId?"This inspection couldn’t be opened in this workspace.":"Inspections are temporarily unavailable."}));
 const admin=createAdminClient();const [properties,resources]=await Promise.all([admin.from("properties").select("id,title,status").eq("organization_id",scope.organizationId).eq("status","active").order("title").limit(250),admin.from("appointment_calendar_resources").select("id,display_name,status").eq("organization_id",scope.organizationId).eq("status","active").order("display_name").limit(100)]);
 const bookedIds=inspections.filter(inspection=>inspection.metadata?.confirmation_mode==="internal"&&["booked","rescheduled"].includes(inspection.status)).map(inspection=>inspection.id);
 const confirmations=bookedIds.length?await admin.from("real_estate_inspection_confirmations").select("inspection_id,appointment_id,property_id,starts_at,timezone,status,provider_message_id").eq("organization_id",scope.organizationId).in("inspection_id",bookedIds):null;
 const receiptIds=(confirmations?.data||[]).flatMap(row=>row.provider_message_id?[row.provider_message_id]:[]);
 const receipts=receiptIds.length?await admin.from("whatsapp_delivery_attempts").select("provider_message_id,status").eq("organization_id",scope.organizationId).in("provider_message_id",receiptIds):null;
 const receiptStatus=new Map((receipts?.data||[]).map(row=>[row.provider_message_id,row.status]));
 const deliveryStates=new Map((confirmations?.data||[]).flatMap(row=>{
   const label=inspectionConfirmationDeliveryLabel(row.status,receiptStatus.get(row.provider_message_id));
   const inspection=inspections.find(item=>item.id===row.inspection_id);
   if(!label||!inspection||inspection.canonical_appointment_id!==row.appointment_id)return [];
   return [[row.inspection_id,Date.parse(row.starts_at)===Date.parse(inspection.requested_start_at||"")?label:`Previous booking time: ${label}`] as const];
 }));
 const previews=new Map((confirmations?.data||[]).flatMap(row=>{
   const inspection=inspections.find(item=>item.id===row.inspection_id);
   if(row.status!=="held"||!inspection||row.appointment_id!==inspection.canonical_appointment_id||row.property_id!==inspection.property_id||Date.parse(row.starts_at)!==Date.parse(inspection.requested_start_at||""))return [];
   const property=properties.data?.find(item=>item.id===row.property_id)?.title;
   const preview=formatInspectionConfirmationPreview({property:property||null,startsAt:row.starts_at,timezone:row.timezone});
   return preview?[[row.inspection_id,preview] as const]:[];
 }));
 return <main className="admin-page real-estate-page"><header className="admin-page-header"><div><p className="admin-kicker">{scope.name}</p><h1>{confirmOnly ? "Inspections to confirm" : "Leads and Inspections"}</h1><p>Requests are not bookings. Confirm an exact property and time in Fluxknight, or use a connected calendar.</p></div><Link href={paths.operations}>Operations overview</Link></header>
 {(scope.slug==="limitless-realty"||surface==="portal")?<nav className="real-estate-links"><Link href={paths.leads}>Existing CRM and leads</Link><Link href={paths.followups}>Follow-ups</Link></nav>:null}
 {resources.error ? <section className="admin-panel" role="status"><p>Calendar routing could not be loaded. Inspection requests can still be reviewed.</p></section> : !(resources.data?.length) ? <section className="admin-panel" role="status"><p>No active calendar is configured. You can still confirm inspections in Fluxknight.</p>{surface==="portal" ? <Link href="/portal/integrations">Open integrations</Link> : null}</section> : null}
 {requestedId ? <nav className="real-estate-links" aria-label="Inspection views"><Link href={paths.inspections}>All inspections</Link></nav> : null}
 {confirmOnly ? <nav className="real-estate-links" aria-label="Inspection views"><Link href={paths.inspections}>All inspections</Link>{page > 1 ? <Link href={`?attention=confirm&page=${page - 1}`}>← Previous</Link> : null}{count > page * size ? <Link href={`?attention=confirm&page=${page + 1}`}>Next →</Link> : null}</nav> : null}
 {error?<section className="admin-panel" role="alert">{error}</section>:<section className="admin-panel">{!inspections.length?<p>{confirmOnly ? "No inspections to confirm on this page." : "No inspection requests exist yet. Maia can record customer intent even before the listing or proposed time is verified."}</p>:null}{inspections.map(inspection=><details key={inspection.id} id={`inspection-${inspection.id}`} open={Boolean(requestedId)} className="admin-record-disclosure"><summary>{inspection.property_query_text||properties.data?.find(property=>property.id===inspection.property_id)?.title||"Inspection enquiry"} <span className="admin-status">{inspection.status.replaceAll("_"," ")}</span></summary><div className="admin-record-disclosure-body"><p>Customer: {inspection.customer_id||"Unresolved"} · Property: {inspection.property_verification_status}</p>{typeof inspection.metadata?.requested_local_date==="string" ? <p>Requested day: {inspection.metadata.requested_local_date} ({inspection.timezone})</p> : null}<p>Requested start: {inspection.requested_start_at?new Date(inspection.requested_start_at).toLocaleString("en-GB",{timeZone:inspection.timezone}):"Not supplied"} ({inspection.timezone})</p><p>Calendar confirmation: {inspection.appointment_external_event_id?"Canonical provider event recorded":inspection.metadata?.confirmation_mode==="internal"&&["booked","rescheduled"].includes(inspection.status)?"Confirmed in Fluxknight (no calendar invite)":"Not confirmed"}</p>{deliveryStates.has(inspection.id)?<p><strong>{deliveryStates.get(inspection.id)}</strong></p>:null}{previews.has(inspection.id)?<div><p><strong>WhatsApp confirmation held · Not sent</strong></p><p>{previews.get(inspection.id)}</p></div>:null}{inspection.unavailable_reason?<p role="alert">{inspection.unavailable_reason}</p>:null}
 {(INSPECTION_REVIEW_STATES as readonly string[]).includes(inspection.status)?<ActionForm action={approveInspectionAction} label="Confirm inspection"><input type="hidden" name="inspection_id" value={inspection.id}/><label>Exact active property<select name="property_id" required defaultValue={inspection.property_id||""}><option value="">Select a verified listing</option>{(properties.data||[]).map(property=><option key={property.id} value={property.id}>{property.title}</option>)}</select></label><p>Local date and time are interpreted in {inspection.timezone}; DST gaps and ambiguous times are rejected.</p><label>Future date/time in {inspection.timezone}<input type="datetime-local" name="requested_start_at" required/></label><label>Booking method<select name="booking_method" defaultValue={resources.data?.length?"calendar":"internal"}><option value="internal">Confirm in Fluxknight (no calendar invite)</option>{resources.data?.length?<option value="calendar">Confirm through connected calendar</option>:null}</select></label><label>Duration in minutes (in-app booking)<input type="number" name="duration_minutes" min={15} max={480} defaultValue={60}/></label><label>Calendar resource<select name="calendar_resource_id" defaultValue=""><option value="">Use configured resource routing</option>{(resources.data||[]).map(resource=><option key={resource.id} value={resource.id}>{resource.display_name||resource.id}</option>)}</select></label><label>Confirm exact proposed action<select name="confirm_approval" defaultValue="no"><option value="no">Not yet</option><option value="yes">Confirm this property, date and time</option></select></label></ActionForm>:null}
 {!["completed","cancelled","no_show"].includes(inspection.status)?<ActionForm action={changeInspectionAction} label="Apply confirmed inspection action"><input name="inspection_id" type="hidden" value={inspection.id}/><label>Action<select name="inspection_action" defaultValue="cancelled"><option value="cancelled">Cancel</option>{["booked","rescheduled"].includes(inspection.status)?<><option value="rescheduled">Reschedule</option><option value="completed">Mark completed after inspection</option><option value="no_show">Mark no-show after start time</option></>:null}</select></label><p>New local date/time is interpreted in the selected timezone.</p><label>New local date/time (reschedule only)<input type="datetime-local" name="requested_start_at"/></label>{inspection.metadata?.confirmation_mode==="internal"?<label>Duration in minutes (reschedule)<input type="number" name="duration_minutes" min={15} max={480} defaultValue={inspection.requested_start_at&&inspection.requested_end_at?(Date.parse(inspection.requested_end_at)-Date.parse(inspection.requested_start_at))/60000:60}/></label>:null}<label>Timezone<input name="timezone" defaultValue={inspection.timezone}/></label><label className="wide">Outcome / change notes<textarea name="notes"/></label><label>Confirm this action<select name="confirm_change" defaultValue="no"><option value="no">Not yet</option><option value="yes">Apply the exact action entered above</option></select></label></ActionForm>:null}</div></details>)}</section>}
 </main>;
}
