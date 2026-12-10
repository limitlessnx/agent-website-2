// Offline only. Only persisted, tenant-scoped snapshots qualify as inputs.
// The result is diagnostic, never permission to link, publish, book or notify.
const nonEmpty = (value) => typeof value === "string" && value.trim() === value && value !== "";
function instant(value) {
  const parts = typeof value === "string" && /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!parts) return null;
  const [, day, time, fraction = "", offset] = parts;
  const local = Date.parse(day + "T" + time + "Z");
  if (!Number.isFinite(local) || new Date(local).toISOString().slice(0, 19) !== day + "T" + time) return null;
  const seconds = Date.parse(day + "T" + time + offset);
  return Number.isFinite(seconds) ? BigInt(seconds) * 1000n + BigInt(fraction.padEnd(6, "0")) : null;
}
export const sameInspectionInstant = (a, b) => {
  const first = instant(a);
  return first !== null && first === instant(b);
};
const result = (decision) => ({ decision });

export function classifyInspectionBookingRecovery({ organizationId, inspection, expectedSourceSystemId, eventRows } = {}) {
  if (!nonEmpty(organizationId) || !inspection || inspection.organization_id !== organizationId)
    return result("invalid_scope");
  if (inspection.status !== "booking_pending") return result("not_pending");
  if (inspection.canonical_appointment_id || inspection.appointment_external_event_id)
    return result("appointment_requires_reconciliation");
  const start = instant(inspection.requested_start_at);
  const end = instant(inspection.requested_end_at);
  if (!nonEmpty(inspection.id) || !nonEmpty(expectedSourceSystemId)
    || !nonEmpty(inspection.customer_id) || !nonEmpty(inspection.property_id)
    || inspection.property_verification_status !== "verified"
    || !nonEmpty(inspection.timezone) || !nonEmpty(inspection.approved_by)
    || instant(inspection.approved_at) === null
    || start === null || end === null || end <= start
    || !Array.isArray(eventRows))
    return result("incomplete_evidence");

  const key = `real-estate-inspection:${inspection.id}:appointment-request`;
  // Mixed or malformed snapshots indicate a broken caller boundary.
  if (eventRows.some((row) => !row || row.organization_id !== organizationId))
    return result("invalid_scope");
  const linkedId = inspection.booking_request_event_id;
  if (linkedId != null && !nonEmpty(linkedId)) return result("incomplete_evidence");
  const candidates = eventRows.filter((row) => row.idempotency_key === key || (linkedId != null && row.id === linkedId));
  if (candidates.length === 0)
    return result(linkedId ? "linked_event_unverified" : "no_event_evidence");
  if (candidates.length !== 1) return result("ambiguous_events");
  const event = candidates[0];
  const payload = event.payload;
  if (!nonEmpty(event.id) || (linkedId && event.id !== linkedId)
    || event.idempotency_key !== key || event.event_type !== "appointment.requested"
    || event.source !== "real_estate_inspection" || event.source_system_id !== expectedSourceSystemId
    || event.customer_id !== inspection.customer_id || event.correlation_id !== inspection.id
    || !payload || Array.isArray(payload) || payload.inspectionId !== inspection.id
    || payload.customerId !== inspection.customer_id || payload.propertyId !== inspection.property_id
    || payload.sourceIntent !== "real_estate_inspection" || payload.timezone !== inspection.timezone
    || !sameInspectionInstant(payload.requestedStart, inspection.requested_start_at)
    || !sameInspectionInstant(payload.requestedEnd, inspection.requested_end_at)
    || !nonEmpty(payload.calendarResourceId))
    return result("event_mismatch");

  // A matching event proves publication, not a confirmed booking or delivery.
  // Future repair must also inspect dispatch state and re-read/lock the row.
  return { decision: linkedId ? "linked_event_matches" : "unlinked_event_matches", eventId: event.id };
}
