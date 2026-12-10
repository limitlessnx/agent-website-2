import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { classifyLeadCreatedShadow as classify } from "../lib/leo-execution/lead-created-shadow.mjs";

const org = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const lead = "00000000-0000-4000-8000-000000000003";
const person = "00000000-0000-4000-8000-000000000004";
const event = "00000000-0000-4000-8000-000000000005";
function fixture() {
  return {
    organizationId: org,
    legacy: { organizationId: org, id: event, idempotencyKey: "event-1", type: "lead.created",
      subjectType: "crm_lead", subjectId: lead, occurredAt: "2026-12-10T10:00:00.123456Z",
      data: { phone: "+234000000000", secret: "not-for-output" } },
    crmLead: { organization_id: org, id: lead, customer_id: person, created_at: "2026-12-10T11:00:00.123456+01:00" },
    contract: { event_type: "lead.created", contract_version: 1, status: "active", required_payload_keys: [] },
  };
}
test("a same-workspace canonical record yields only shadow classification, never IDs or raw metadata", () => {
  const input = fixture(), before = structuredClone(input);
  const output = classify(input);
  assert.deepEqual(output, { eligible: true, eventType: "lead.created", contractVersion: 1, mode: "shadow_only" });
  assert.deepEqual(input, before);
  assert.deepEqual(classify(input), output);
});
test("tenant ownership must agree at both legacy and persisted boundaries", () => {
  for (const m of [
    (f) => { f.organizationId = other; },
    (f) => { f.legacy.organizationId = other; },
    (f) => { f.crmLead.organization_id = other; },
  ]) { const f = fixture(); m(f); assert.equal(classify(f).eligible, false); }
});
test("same name is insufficient: only an active unchanged v1 contract is accepted", () => {
  for (const change of [{status:"draft"}, {event_type:"lead.qualified"}, {contract_version:2}, {required_payload_keys:["leadId"]}]) {
    const f = fixture(); Object.assign(f.contract, change);
    assert.equal(classify(f).reason, "contract_missing_or_changed");
  }
});
test("unsupported transitions never acquire inferred aliases", () => {
  for (const type of ["lead.qualified", "appointment.booked", "payment.received", "campaign.delivered", "workflow.failed"]) {
    const f = fixture(); f.legacy.type = type;
    assert.equal(classify(f).reason, "transition_not_mapped");
  }
});
test("phone-only, weak subject or missing idempotency evidence fails", () => {
  for (const change of [{subjectType:"legacy_lead"}, {subjectId:"+234000000000"}, {idempotencyKey:" "}, {id:null}]) {
    const f = fixture(); Object.assign(f.legacy, change);
    assert.equal(classify(f).reason, "legacy_evidence_incomplete");
  }
});
test("wrong or missing authoritative record and missing canonical customer fail", () => {
  const wrong = fixture(); wrong.crmLead.id = other;
  const noLead = fixture(); noLead.crmLead = null;
  const noCustomer = fixture(); noCustomer.crmLead.customer_id = null;
  assert.equal(classify(wrong).reason,"canonical_record_mismatch");
  assert.equal(classify(noLead).reason,"canonical_record_mismatch");
  assert.equal(classify(noCustomer).reason,"canonical_customer_missing");
});
test("a report must match the persisted creation time, including sub-millisecond precision", () => {
  for (const occurredAt of ["2026-12-10T10:00:00.123457Z", "2026-12-10T10:00:00.123456", "2026-02-31T10:00:00Z", null]) {
    const f = fixture(); f.legacy.occurredAt = occurredAt;
    assert.equal(classify(f).reason, "creation_time_mismatch");
  }
});
test("validator has no live dependencies, data store, or dispatch API", () => {
  const source = readFileSync(new URL("../lib/leo-execution/lead-created-shadow.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\b(?:import|fetch|supabase|process|dispatch|publishSystemEvent)\s*[(.{]/);
});
