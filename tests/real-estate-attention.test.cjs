/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-typescript.cjs");
const policy = load("lib/real-estate-attention-policy.ts");
const now = Date.parse("2026-12-09T08:00:00Z");
const due = { id: "due", status: "pending", sequence_id: "active", scheduled_at: "2026-12-09T07:59:59Z" };
const active = { id: "active", status: "active", consent_state: "opted_in" };

test("only real due steps in runnable sequences count; date-only installments use Lagos midnight", () => {
  assert.equal(policy.isDueFollowup(due, active, now), true);
  assert.equal(policy.isDueFollowup({ ...due, sequence_id: null }, undefined, now), true);
  assert.equal(policy.isDueFollowup(due, undefined, now), false);
  for (const state of ["paused", "stopped", "completed"]) assert.equal(policy.isDueFollowup(due, { ...active, status: state }, now), false);
  assert.equal(policy.isDueFollowup(due, { ...active, consent_state: "opted_out" }, now), false);
  assert.equal(policy.isDueFollowup(due, { ...active, consent_state: "unknown" }, now), false);
  assert.equal(policy.isDueFollowup({ ...due, status: "sent" }, active, now), false);
  assert.equal(policy.isDueFollowup({ ...due, scheduled_at: "2026-12-09T08:00:01Z" }, active, now), false);
  assert.equal(policy.isDueFollowup({ ...due, scheduled_at: "invalid" }, active, now), false);
  assert.equal(policy.lagosDate(new Date("2026-12-09T22:59:59Z")), "2026-12-09");
  assert.equal(policy.lagosDate(new Date("2026-12-09T23:00:00Z")), "2026-12-10");
});

function service(fixtures, errors = []) {
  const calls = [];
  const mod = load("lib/real-estate-attention.ts", {
    "@/lib/real-estate-attention-policy": policy,
    "@/lib/supabase/admin": { createAdminClient: () => ({ from(table) {
      const filters = [];
      const query = { table, filters };
      calls.push(query);
      const b = {};
      for (const method of ["select", "eq", "in", "lte", "lt", "gt", "order", "range"]) {
        b[method] = (...args) => { filters.push([method, ...args]); return b; };
      }
      b.then = (resolve, reject) => {
        assert.ok(filters.some(([method, key, value]) => method === "eq" && key === "organization_id" && value === "test-tenant"));
        const data = fixtures[table] || [];
        return Promise.resolve({ data, count: data.length, error: errors.includes(table) ? "failed" : null }).then(resolve, reject);
      };
      return b;
    } }) },
  });
  return { mod, calls };
}

test("counts and queues share scoped predicates and distinguish zero, denied and unavailable", async () => {
  const h = service({
    follow_ups: [due, { ...due, id: "paused-step", sequence_id: "paused" }],
    limitless_maia_followup_sequences: [active, { id: "paused", status: "paused", consent_state: "opted_in" }],
    real_estate_inspections: [{ id: "inspection" }],
    payment_plans: [{ id: "plan" }, { id: "plan-2" }],
  });
  const counts = await h.mod.getRealEstateAttention("test-tenant", { appointments: true, financial: true });
  assert.deepEqual({ ...counts }, { followups: 1, inspections: 1, installments: 2 });
  await h.mod.listOverdueInstallments("test-tenant", 2, 10);
  const installmentQueries = h.calls.filter(q => q.table === "payment_plans").map(q => q.filters);
  assert.deepEqual(installmentQueries[0].filter(([m]) => m !== "range"), installmentQueries[1].filter(([m]) => m !== "range"));
  assert.ok(installmentQueries[1].some(([m, a, b]) => m === "range" && a === 10 && b === 19));
  assert.ok(installmentQueries[1].some(([m, a, b]) => m === "gt" && a === "outstanding_balance" && b === 0));
  const empty = service({});
  assert.deepEqual({ ...await empty.mod.getRealEstateAttention("test-tenant", { appointments: true, financial: true }) }, { followups: 0, inspections: 0, installments: 0 });
  const denied = service({}, ["follow_ups"]);
  assert.deepEqual({ ...await denied.mod.getRealEstateAttention("test-tenant", { appointments: false, financial: false }) }, { followups: null, inspections: undefined, installments: undefined });
  assert.deepEqual(denied.calls.map(q => q.table), ["follow_ups"]);
});
