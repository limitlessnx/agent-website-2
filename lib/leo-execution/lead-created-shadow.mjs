// Offline-only check. No database or runtime imports; never returns an event envelope.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const scopeId = (v) => typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const reject = (reason) => ({ eligible: false, reason });

function instant(value) {
  if (typeof value !== "string") return null;
  const parts = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?(Z|[+-]\d\d:\d\d)$/.exec(value);
  if (!parts) return null;
  const local = Date.parse(parts[1] + "T" + parts[2] + "Z");
  const utc = Date.parse(parts[1] + "T" + parts[2] + parts[4]);
  if (!Number.isFinite(local) || !Number.isFinite(utc) || new Date(local).toISOString().slice(0, 19) !== parts[1] + "T" + parts[2]) return null;
  return String(utc) + ":" + (parts[3] || "").padEnd(6, "0");
}

/**
 * Compare a serialized Leo report to an independently loaded, tenant-scoped
 * crm_leads row and the active canonical contract. This is not authorization
 * to publish, copy history, or infer a missing relationship.
 */
export function classifyLeadCreatedShadow({ organizationId, legacy, crmLead, contract } = {}) {
  const org = scopeId(organizationId);
  if (!org || !object(legacy) || scopeId(legacy.organizationId) !== org) return reject("tenant_scope_mismatch");
  if (legacy.type !== "lead.created") return reject("transition_not_mapped");
  if (!object(contract) || contract.status !== "active" || contract.event_type !== legacy.type ||
      contract.contract_version !== 1 || !Array.isArray(contract.required_payload_keys) || contract.required_payload_keys.length !== 0) {
    return reject("contract_missing_or_changed");
  }
  if (legacy.subjectType !== "crm_lead" || !scopeId(legacy.subjectId) || !scopeId(legacy.id) ||
      typeof legacy.idempotencyKey !== "string" || !legacy.idempotencyKey.trim() || legacy.idempotencyKey.length > 180) {
    return reject("legacy_evidence_incomplete");
  }
  if (!object(crmLead) || scopeId(crmLead.organization_id) !== org || scopeId(crmLead.id) !== scopeId(legacy.subjectId)) {
    return reject("canonical_record_mismatch");
  }
  if (!scopeId(crmLead.customer_id)) return reject("canonical_customer_missing");
  const eventAt = instant(legacy.occurredAt);
  if (eventAt === null || eventAt !== instant(crmLead.created_at)) return reject("creation_time_mismatch");
  return { eligible: true, eventType: "lead.created", contractVersion: 1, mode: "shadow_only" };
}
