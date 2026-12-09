import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;
type Inspection = {
  id: string; status: string; customer_id: string | null; property_id: string | null;
  property_query_text: string | null; requested_start_at: string | null; requested_end_at?: string | null; timezone: string;
  canonical_appointment_id: string | null; appointment_external_event_id: string | null;
  metadata?: unknown;
};
type Appointment = {
  id: string; status: string; customer_id: string | null; start_at: string | null;
  external_event_id: string | null; external_calendar_id?: string | null; calendar_resource_id?: string | null;
  provider?: string | null; correlation_id?: string | null; metadata?: unknown; end_at?: string | null; assigned_membership_id: string | null;
};
export type SiteVisit = {
  id: string; title: string; customerName: string | null; startAt: string | null;
  requestedDay: string | null;
  timezone: string; status: "Requested" | "Awaiting confirmation" | "Confirmed" | "Needs review";
  assigned: boolean;
};

const PENDING = ["requested", "requested_verification", "unavailable", "booking_pending", "reschedule_pending", "cancellation_pending"];
const BOOKED = ["booked", "rescheduled"];
const FIELDS = "id,status,customer_id,property_id,property_query_text,requested_start_at,requested_end_at,timezone,canonical_appointment_id,appointment_external_event_id,metadata";

export function readSiteVisitRequestedDay(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== "object" || !("requested_local_date" in metadata)) return null;
  const day = metadata.requested_local_date;
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const parsed = new Date(day + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day ? day : null;
}

function internalMarker(value: unknown) {
  return Boolean(value && typeof value === "object" && "confirmation_mode" in value && value.confirmation_mode === "internal");
}
function sameInstant(left: string | null | undefined, right: string | null | undefined) {
  return Boolean(left && right && Date.parse(left) === Date.parse(right));
}
export function projectSiteVisit(inspection: Inspection, appointment?: Appointment) {
  if (appointment && ["cancelled", "completed", "no_show"].includes(appointment.status)) return null;
  const internal = internalMarker(inspection.metadata);
  const sourceVerified = appointment && (internal
    ? appointment.provider === "fluxknight_internal" && internalMarker(appointment.metadata)
      && appointment.correlation_id === inspection.id && appointment.external_event_id === null
      && appointment.external_calendar_id === null && appointment.calendar_resource_id === null
      && !inspection.appointment_external_event_id
      && sameInstant(appointment.start_at,inspection.requested_start_at) && sameInstant(appointment.end_at,inspection.requested_end_at)
      && (inspection.status === "booked" ? appointment.status === "confirmed" : appointment.status === "rescheduled")
    : appointment.provider !== "fluxknight_internal" && inspection.appointment_external_event_id
      && appointment.external_event_id === inspection.appointment_external_event_id);
  const confirmed = Boolean(appointment && BOOKED.includes(inspection.status) &&
    ["confirmed", "rescheduled"].includes(appointment.status) &&
    appointment.id === inspection.canonical_appointment_id && appointment.start_at &&
    inspection.customer_id && appointment.customer_id === inspection.customer_id &&
    sourceVerified);
  const status: SiteVisit["status"] = confirmed ? "Confirmed"
    : inspection.status === "requested" || inspection.status === "requested_verification" ? "Requested"
    : inspection.status === "unavailable" || BOOKED.includes(inspection.status) ? "Needs review"
    : "Awaiting confirmation";
  return {
    status, startAt: confirmed ? appointment!.start_at : inspection.requested_start_at,
    requestedDay: confirmed ? null : readSiteVisitRequestedDay(inspection.metadata),
    assigned: confirmed && Boolean(appointment?.assigned_membership_id),
  };
}

/** Use tenant-owned inspection records, including requests made before a calendar exists. */
export async function getSiteVisits(admin: Admin, organizationId: string, now = new Date()): Promise<SiteVisit[]> {
  const [pending, booked] = await Promise.all([
    admin.from("real_estate_inspections").select(FIELDS).eq("organization_id", organizationId)
      .in("status", PENDING).order("updated_at", { ascending: false }).limit(5),
    admin.from("real_estate_inspections").select(FIELDS).eq("organization_id", organizationId)
      .in("status", BOOKED).gte("requested_start_at", now.toISOString())
      .order("requested_start_at", { ascending: true }).limit(5),
  ]);
  if (pending.error || booked.error) throw new Error("Site visits could not be loaded.");
  const rows = [...(pending.data || []), ...(booked.data || [])] as Inspection[];
  const ids = (key: "canonical_appointment_id" | "customer_id" | "property_id") =>
    [...new Set(rows.flatMap(row => row[key] ? [row[key]!] : []))];
  const appointmentIds = ids("canonical_appointment_id"), customerIds = ids("customer_id"), propertyIds = ids("property_id");
  const [appointments, customers, properties] = await Promise.all([
    appointmentIds.length ? admin.from("appointments").select("id,status,customer_id,start_at,end_at,external_event_id,external_calendar_id,calendar_resource_id,provider,correlation_id,metadata,assigned_membership_id")
      .eq("organization_id", organizationId).in("id", appointmentIds) : null,
    customerIds.length ? admin.from("crm_customers").select("id,full_name")
      .eq("organization_id", organizationId).in("id", customerIds) : null,
    propertyIds.length ? admin.from("properties").select("id,title")
      .eq("organization_id", organizationId).in("id", propertyIds) : null,
  ]);
  if (appointments?.error || customers?.error || properties?.error) throw new Error("Site visit details could not be verified.");
  const byAppointment = new Map((appointments?.data || []).map(row => [row.id, row as Appointment]));
  const byCustomer = new Map((customers?.data || []).map(row => [row.id, row.full_name as string | null]));
  const byProperty = new Map((properties?.data || []).map(row => [row.id, row.title as string | null]));
  const visits = rows.flatMap(row => {
    const view = projectSiteVisit(row, byAppointment.get(row.canonical_appointment_id || ""));
    if (!view || (view.status === "Confirmed" && Date.parse(view.startAt || "") < now.getTime())) return [];
    return [{ ...view, id: row.id, timezone: row.timezone,
      title: byProperty.get(row.property_id || "") || row.property_query_text || "Inspection enquiry",
      customerName: byCustomer.get(row.customer_id || "") || null }];
  });
  // Reserve room for both groups when both exist. Keep requests without a proposed time visible.
  const actionable = visits.filter(row => row.status !== "Confirmed");
  const confirmed = visits.filter(row => row.status === "Confirmed");
  const first = actionable.slice(0, confirmed.length ? 3 : 5);
  const second = confirmed.slice(0, 5 - first.length);
  return [...first, ...second, ...actionable.slice(first.length)].slice(0, 5);
}
