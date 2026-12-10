import assert from "node:assert/strict";
import test from "node:test";
import { checkInspectionRoutingProof as check, checkGoogleInspectionConnectionGeneration as checkGeneration } from "../lib/leo-execution/inspection-routing-proof.mjs";
const approved = Object.freeze({ version: 1, organizationId: "org-a", sourceSystemId: "source-a",
  resourceId: "resource-a", membershipId: "staff-a", integrationId: "integration-a",
  provider: "google_calendar", calendarId: "private-calendar-a", resourceTimeZone: "Africa/Lagos" });
const resource = Object.freeze({ organization_id: "org-a", id: "resource-a", status: "active",
  provider: "google_calendar", integration_id: "integration-a", external_calendar_id: "private-calendar-a",
  assigned_membership_id: "staff-a", timezone: "Africa/Lagos" });
const membership = Object.freeze({ organization_id: "org-a", id: "staff-a", status: "active" });
const integration = Object.freeze({ organization_id: "org-a", id: "integration-a", status: "connected", provider: "google_calendar" });
const sourceSystem = Object.freeze({ organization_id: "org-a", id: "source-a", status: "active" });
const run = (patch = {}) => check({ organizationId: "org-a", approved, resource, membership, integration, sourceSystem, ...patch });
const blocked = (reason) => ({ matches: false, reason });

test("proves the exact binding without returning calendar identifiers", () => {
  assert.deepEqual(run(),{ matches: true, reason: "binding_matches" });
});
test("requires independently scoped, active resource, integration, and staff rows", () => {
  assert.deepEqual(run({sourceSystem:{...sourceSystem,id:"different-source"}}),blocked("source_unverified"));
  assert.deepEqual(run({resource:{...resource, organization_id:"org-b"}}),blocked("resource_scope"));
  assert.deepEqual(run({resource:{...resource, status:"paused"}}),blocked("resource_inactive"));
  assert.deepEqual(run({integration:{...integration, organization_id:"org-b"}}),blocked("integration_unverified"));
  assert.deepEqual(run({integration:{...integration, status:"configured"}}),blocked("integration_unverified"));
  assert.deepEqual(run({membership:{...membership, organization_id:"org-b"}}),blocked("staff_unverified"));
  assert.deepEqual(run({membership:{...membership, status:"suspended"}}),blocked("staff_unverified"));
});
test("holds a changed assignment, account, calendar or time zone instead of rerouting", () => {
  assert.deepEqual(run({resource:{...resource,assigned_membership_id:"staff-b"}}),blocked("staff_assignment_changed"));
  assert.deepEqual(run({resource:{...resource,assigned_membership_id:null}}),blocked("staff_assignment_changed"));
  for (const patch of [{integration_id:"integration-b"},{provider:"other"},{external_calendar_id:"calendar-b"},{timezone:"UTC"}])
    assert.deepEqual(run({resource:{...resource,...patch}}),blocked("calendar_binding_changed"));
});
test("supports explicitly unassigned shared calendars, not missing approval evidence", () => {
  const shared = {approved:{...approved,membershipId:null},resource:{...resource,assigned_membership_id:null}};
  assert.deepEqual(run({...shared,membership:null}),{matches:true,reason:"binding_matches"});
  assert.deepEqual(run(shared),blocked("unexpected_staff"));
  assert.deepEqual(run({approved:{...approved,membershipId:undefined}}),blocked("invalid_approval"));
  assert.deepEqual(run({approved:{...approved,version:2}}),blocked("invalid_approval"));
});

const connectionSelectedAt = "2026-12-11T09:00:00.123456Z";
const verified = {
  organizationId:"org-a", resource, membership, sourceSystem,
  approved:{...approved,connectionSelectedAt},
  integration:{...integration,last_connected_at:"2026-12-11T10:00:00.123456+01:00",
    configuration:{calendar_selection_pending:false}},
};
test("uses the verified selection generation without fingerprinting token refresh timestamps",()=>{
  assert.deepEqual(checkGeneration({...verified,integration:{...verified.integration,
    updated_at:"later",last_checked_at:"later",last_rotated_at:"later"}}),
    {matches:true,reason:"connection_generation_matches"});
});
test("holds after reconnect or reselection even if IDs and account label stay the same",()=>{
  assert.deepEqual(checkGeneration({...verified,integration:{...verified.integration,
    last_connected_at:"2026-12-11T09:00:00.123457Z"}}),blocked("connection_generation_unverified"));
  assert.deepEqual(checkGeneration({...verified,approved:{...verified.approved,connectionSelectedAt:undefined}}),
    blocked("connection_generation_unverified"));
  assert.deepEqual(checkGeneration({...verified,integration:{...verified.integration,last_connected_at:null}}),
    blocked("connection_generation_unverified"));
});
test("configured, pending-selection, and legacy missing selection evidence fail closed",()=>{
  assert.deepEqual(checkGeneration({...verified,integration:{...verified.integration,status:"configured"}}),
    blocked("integration_unverified"));
  for(const configuration of [{calendar_selection_pending:true},{},null])
    assert.deepEqual(checkGeneration({...verified,integration:{...verified.integration,configuration}}),
      blocked("calendar_selection_unverified"));
});
test("generation equality cannot override a mismatched or unscoped resource",()=>{
  assert.deepEqual(checkGeneration({...verified,resource:{...resource,organization_id:"org-b"}}),blocked("resource_scope"));
  assert.deepEqual(checkGeneration({...verified,resource:{...resource,external_calendar_id:"other"}}),
    blocked("calendar_binding_changed"));
});
