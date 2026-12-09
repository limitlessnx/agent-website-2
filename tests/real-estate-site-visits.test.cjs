/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const load = require("./helpers/load-typescript.cjs");
const { projectSiteVisit, getSiteVisits } = load("lib/real-estate-site-visits.ts");

const request = { id: "inspection-a", status: "requested", customer_id: "customer-a",
  property_id: "property-a", property_query_text: null, requested_start_at: null,
  timezone: "Africa/Lagos", canonical_appointment_id: null, appointment_external_event_id: null,
  metadata: { requested_local_date: "2026-12-11" } };
const booking = { ...request, status: "booked", requested_start_at: "2030-01-01T10:00:00Z",
  canonical_appointment_id: "appointment-a", appointment_external_event_id: "calendar-event-a" };
const confirmed = { id: "appointment-a", status: "confirmed", customer_id: "customer-a",
  start_at: "2030-01-01T10:00:00Z", external_event_id: "calendar-event-a", assigned_membership_id: "agent-a" };

test("Maia requests appear without a calendar; only a matching provider-backed booking confirms", () => {
  assert.equal(projectSiteVisit(request)?.status, "Requested");
  assert.equal(projectSiteVisit(request)?.startAt, null);
  assert.equal(projectSiteVisit(request)?.requestedDay, "2026-12-11");
  assert.equal(projectSiteVisit({ ...request, metadata: { requested_local_date: "2026-02-30" } })?.requestedDay, null);
  assert.equal(projectSiteVisit({ ...request, metadata: { requested_local_date: "11 December" } })?.requestedDay, null);
  assert.equal(projectSiteVisit({ ...booking, status: "booking_pending" }, confirmed)?.status, "Awaiting confirmation");
  assert.equal(projectSiteVisit(booking)?.status, "Needs review");
  assert.equal(projectSiteVisit(booking, { ...confirmed, external_event_id: null })?.status, "Needs review");
  assert.equal(projectSiteVisit(booking, { ...confirmed, customer_id: "customer-other" })?.status, "Needs review");
  assert.equal(projectSiteVisit(booking, { ...confirmed, id: "appointment-other" })?.status, "Needs review");
  assert.equal(projectSiteVisit(booking, { ...confirmed, status: "cancelled" }), null);
  assert.equal(projectSiteVisit(booking, confirmed)?.status, "Confirmed");
  assert.equal(projectSiteVisit(booking, confirmed)?.assigned, true);
  assert.equal(projectSiteVisit(booking, confirmed)?.requestedDay, null);
});

test("inspection card reads and enriches only the active workspace's records", async () => {
  const calls = [];
  const admin = { from(table) {
    const filters = [];
    const b = {};
    for (const method of ["select", "eq", "in", "order", "limit", "gte"]) b[method] = (...args) => { filters.push([method, ...args]); return b; };
    b.then = (resolve, reject) => {
      assert.ok(filters.some(([method, field, value]) => method === "eq" && field === "organization_id" && value === "tenant-a"));
      calls.push(table);
      const data = {
        real_estate_inspections: filters.some(([method]) => method === "gte") ? [{ ...booking, id: "inspection-booked" }] : [request],
        appointments: [confirmed],
        crm_customers: [{ id: request.customer_id, full_name: "Synthetic client" }],
        properties: [{ id: request.property_id, title: "Synthetic property" }],
      };
      return Promise.resolve({ data: data[table], error: null }).then(resolve, reject);
    };
    return b;
  }};
  const rows = await getSiteVisits(admin, "tenant-a", new Date("2026-12-09T09:00:00Z"));
  assert.deepEqual(Array.from(rows, r => [r.id, r.title, r.status]), [
    ["inspection-a", "Synthetic property", "Requested"],
    ["inspection-booked", "Synthetic property", "Confirmed"],
  ]);
  assert.equal(rows[0].customerName, "Synthetic client");
  assert.deepEqual(calls.sort(), ["appointments", "crm_customers", "properties", "real_estate_inspections", "real_estate_inspections"]);
});

test("dashboard deep-link opens an exact inspection only after resolving workspace access", () => {
  const home = fs.readFileSync("components/admin/DashboardHomeExperience.tsx", "utf8");
  const details = fs.readFileSync("components/real-estate/InspectionsPage.tsx", "utf8");
  const service = fs.readFileSync("lib/real-estate-inspections.ts", "utf8");
  assert.match(home, /paths\.inspections\}\?inspection=\$\{encodeURIComponent\(viewing\.id\)/);
  assert.match(details, /requireRealEstateAccess\("appointments.read", surface\)[\s\S]*loadRealEstateInspection\(scope.organizationId,requestedId\)/);
  assert.match(details, /open=\{Boolean\(requestedId\)\}/);
  assert.match(service, /loadRealEstateInspection\([\s\S]*?from\("real_estate_inspections"\)\.select\("\*"\)\.eq\("organization_id", organizationId\)\.eq\("id", inspectionId\)/);
});

test("an in-app inspection is confirmed only with the matching canonical appointment, slot and customer", () => {
  const marker={confirmation_mode:"internal"};
  const end="2030-01-01T11:00:00Z";
  const inspection={...booking,requested_end_at:end,appointment_external_event_id:null,metadata:marker};
  const appt={...confirmed,end_at:end,external_event_id:null,external_calendar_id:null,calendar_resource_id:null,
    metadata:marker,provider:"fluxknight_internal",correlation_id:inspection.id};
  assert.equal(projectSiteVisit(inspection,appt).status,"Confirmed");
  for(const invalid of [
    {metadata:{}},{provider:"google_calendar"},{correlation_id:"unrelated"},
    {customer_id:"unrelated"},{external_event_id:"unexpected"},{calendar_resource_id:"unexpected"},
    {start_at:"2030-01-01T10:01:00Z"},{end_at:"2030-01-01T11:01:00Z"},{status:"rescheduled"},
  ]) assert.equal(projectSiteVisit(inspection,{...appt,...invalid}).status,"Needs review");
  assert.equal(projectSiteVisit({...inspection,status:"requested"},appt).status,"Requested");
  assert.equal(projectSiteVisit({...inspection,status:"rescheduled"},{...appt,status:"rescheduled"}).status,"Confirmed");
});
