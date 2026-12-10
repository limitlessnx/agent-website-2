import assert from "node:assert/strict";
import test from "node:test";
import { classifyInspectionBookingRecovery as classify } from "../lib/leo-execution/inspection-booking-recovery-shadow.mjs";

const inspection = Object.freeze({
  id: "inspection-a", organization_id: "org-a", status: "booking_pending",
  customer_id: "customer-a", property_id: "estate-a", property_verification_status: "verified",
  approved_by: "agent-a", approved_at: "2026-12-10T11:00:00Z", timezone: "Africa/Lagos",
  requested_start_at: "2026-12-11T10:00:00+01:00", requested_end_at: "2026-12-11T11:00:00+01:00",
});
const event = Object.freeze({
  id: "event-a", organization_id: "org-a", event_type: "appointment.requested",
  source: "real_estate_inspection", source_system_id: "source-a", customer_id: "customer-a",
  correlation_id: "inspection-a", idempotency_key: "real-estate-inspection:inspection-a:appointment-request",
  payload: Object.freeze({
    inspectionId: "inspection-a", customerId: "customer-a", propertyId: "estate-a",
    requestedStart: "2026-12-11T09:00:00Z", requestedEnd: "2026-12-11T10:00:00Z",
    timezone: "Africa/Lagos", calendarResourceId: "resource-a", sourceIntent: "real_estate_inspection",
  }),
});
const run = (i = inspection, rows = [event], input = {}) =>
  classify({ organizationId: "org-a", inspection: i, eventRows: rows, expectedSourceSystemId: "source-a", ...input });

test("recognizes a previously published but unlinked event without creating or booking anything", () => {
  assert.deepEqual(run(), { decision: "unlinked_event_matches", eventId: "event-a" });
  assert.deepEqual(run({ ...inspection, booking_request_event_id: "event-a" }),
    { decision: "linked_event_matches", eventId: "event-a" });
});
test("missing evidence is not permission to re-publish, even after the pending write succeeded", () => {
  assert.deepEqual(run(inspection, []), { decision: "no_event_evidence" });
  assert.deepEqual(run({ ...inspection, booking_request_event_id: "event-a" }, []),
    { decision: "linked_event_unverified" });
  assert.deepEqual(run(inspection, null), { decision: "incomplete_evidence" });
  assert.deepEqual(run(inspection, [event], { expectedSourceSystemId: null }), { decision: "incomplete_evidence" });
});
test("rejects cross-tenant or ambiguous snapshots without disclosing event IDs", () => {
  assert.deepEqual(run({ ...inspection, organization_id: "org-b" }), { decision: "invalid_scope" });
  assert.deepEqual(run(inspection, [event, { ...event, organization_id: "org-b" }]), { decision: "invalid_scope" });
  assert.deepEqual(run(inspection, [event, { ...event, id: "event-b" }]), { decision: "ambiguous_events" });
});
test("distinguishes revisions and unrelated operations from an exact lookup", () => {
  for (const changed of [
    { event_type: "appointment.cancelled" }, { source_system_id: "source-b" },
    { customer_id: "customer-b" }, { correlation_id: "inspection-b" },
    ...[ { inspectionId: "inspection-b" }, { customerId: "customer-b" }, { propertyId: "estate-b" },
      { timezone: "UTC" }, { requestedEnd: "2026-12-11T10:30:00Z" }, { calendarResourceId: null } ]
      .map((patch) => ({ payload: { ...event.payload, ...patch } })),
  ]) assert.deepEqual(run(inspection, [{ ...event, ...changed }]), { decision: "event_mismatch" });
  assert.deepEqual(run({ ...inspection, booking_request_event_id: "event-b" }), { decision: "event_mismatch" });
});
test("does not reopen progressed bookings or infer approval from partial data", () => {
  assert.deepEqual(run({ ...inspection, status: "booked" }), { decision: "not_pending" });
  assert.deepEqual(run({ ...inspection, canonical_appointment_id: "a" }),
    { decision: "appointment_requires_reconciliation" });
  assert.deepEqual(run({ ...inspection, approved_at: null }), { decision: "incomplete_evidence" });
  assert.deepEqual(run({ ...inspection, requested_end_at: "2026-12-11T09:00:00Z" }), { decision: "incomplete_evidence" });
});

test("preserves PostgreSQL microseconds and rejects normalized invalid dates", () => {
  assert.deepEqual(run(inspection, [{ ...event, payload: { ...event.payload,
    requestedStart: "2026-12-11T09:00:00.000001Z" } }]), { decision: "event_mismatch" });
  assert.deepEqual(run({ ...inspection, approved_at: "2026-02-30T11:00:00Z" }), { decision: "incomplete_evidence" });
});
