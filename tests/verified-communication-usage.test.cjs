/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-typescript.cjs");
const { observeResendDelivery, observeMaiaCallDuration } = load("lib/runtime/verified-communication-usage.ts");
const org = "10000000-0000-4000-8000-000000000001", other = "10000000-0000-4000-8000-000000000002";
const event = "20000000-0000-4000-8000-000000000001", message = "30000000-0000-4000-8000-000000000001";
const debit = "40000000-0000-4000-8000-000000000001", agent = "50000000-0000-4000-8000-000000000001";

function fixture() {
  const writes = new Map();
  const rows = {
    gencouv_email_events: [{ id: event, email_message_id: message, organization_id: org, provider: "resend", provider_event_id: "e1", provider_email_id: "email1", event_type: "email.delivered", occurred_at: "2026-12-09T13:00:00Z" }],
    gencouv_email_messages: [{ id: message, organization_id: org, provider: "resend", provider_email_id: "email1", direction: "outbound" }],
    flux_credit_ledger: [{ id: debit, organization_id: org, source: "maia_whatsapp_calling", action_key: "leo_voice_minute", transaction_type: "usage", credit_delta: -20, metadata: { call_id: "call1", phone_number_id: "12345", agent_id: agent } }],
  };
  let errorOnInsert = null;
  const admin = { from(table) {
    let filters = [];
    const data = () => [...(table === "usage_ledger" ? writes.values() : rows[table])].filter(row => filters.every(fn => fn(row)));
    const at = (row, key) => key.startsWith("metadata->>") ? row.metadata[key.slice(11)] : row[key];
    const q = {
      select() { return q; },
      eq(key, value) { filters.push(row => at(row, key) === value); return q; },
      lt(key, value) { filters.push(row => row[key] < value); return q; },
      async limit(n) { return { data: data().slice(0, n) }; },
      async maybeSingle() { return data().length > 1 ? { error: true } : { data: data()[0] || null }; },
      async insert(row) {
        assert.equal(table, "usage_ledger", "observations must never write financial records");
        if (errorOnInsert) return { error: errorOnInsert };
        if (writes.has(row.id)) return { error: { code: "23505" } };
        writes.set(row.id, row); return { error: null };
      },
    };
    return q;
  } };
  return { admin, rows, writes, failInsert() { errorOnInsert = { code: "unavailable" }; } };
}
const call = { organizationId: org, agentId: agent, phoneNumberId: "12345", callId: "call1", event: "terminate", status: "COMPLETED", duration: 61 };

test("confirmed email delivery observes only one outbound message even across distinct signed event IDs", async () => {
  const f = fixture();
  f.rows.gencouv_email_events.push({ ...f.rows.gencouv_email_events[0], id: "20000000-0000-4000-8000-000000000002", provider_event_id: "e2" });
  assert.equal(await observeResendDelivery(f.admin, org, "e1", "email1"), "recorded");
  assert.equal(await observeResendDelivery(f.admin, org, "e2", "email1"), "duplicate");
  const row = [...f.writes.values()][0];
  assert.equal(row.usage_type, "email_message");
  assert.equal(row.metadata.delivery_event_id, event);
  assert.equal(row.metadata.credit_link, "unlinked");
  assert.equal(row.occurred_at, "2026-12-09T13:00:00Z");
  assert.equal(f.writes.size, 1);
});

test("wrong tenant, provider identity, or non-delivery leaves email usage unlinked", async () => {
  const f = fixture();
  assert.equal(await observeResendDelivery(f.admin, other, "e1", "email1"), "unlinked");
  assert.equal(await observeResendDelivery(f.admin, org, "e1", "email2"), "unlinked");
  f.rows.gencouv_email_events[0].event_type = "email.opened";
  assert.equal(await observeResendDelivery(f.admin, org, "e1", "email1"), "unlinked");
  assert.equal(f.writes.size, 0);
});

test("provider-reported seconds join one immutable tenant debit and replays do not overwrite", async () => {
  const f = fixture();
  assert.equal(await observeMaiaCallDuration(f.admin, call), "recorded");
  assert.equal(await observeMaiaCallDuration(f.admin, { ...call, duration: "61" }), "duplicate");
  assert.equal(await observeMaiaCallDuration(f.admin, { ...call, duration: 99 }), "conflict");
  const row = [...f.writes.values()][0];
  assert.equal(row.usage_type, "voice_seconds");
  assert.equal(row.quantity, 61);
  assert.equal(row.metadata.flux_credit_ledger_id, debit);
  assert.equal(row.metadata.duration_evidence, "provider_terminal_duration");
  assert.equal(f.rows.flux_credit_ledger[0].credit_delta, -20);
});

test("unanswered and malformed calls never become measured seconds; unrelated or ambiguous debits never link", async () => {
  const f = fixture();
  for (const duration of [null, 0, "", -1, 0.5, true, "1e2", 90000]) {
    assert.equal(await observeMaiaCallDuration(f.admin, { ...call, duration }), "unmeasured");
  }
  for (const patch of [{status:"FAILED"},{event:"connect"}]) {
    assert.equal(await observeMaiaCallDuration(f.admin, { ...call, ...patch }), "unmeasured");
  }
  for (const patch of [{organizationId:other},{phoneNumberId:"678"},{callId:"other"},{agentId:other}]) {
    assert.equal(await observeMaiaCallDuration(f.admin, { ...call, ...patch }), "unlinked");
  }
  f.rows.flux_credit_ledger.push({...f.rows.flux_credit_ledger[0]});
  assert.equal(await observeMaiaCallDuration(f.admin, call), "unlinked");
  assert.equal(f.writes.size, 0);
});

test("storage failure is explicit instead of reporting counted email", async () => {
  const f = fixture();
  f.failInsert();
  await assert.rejects(observeResendDelivery(f.admin, org, "e1", "email1"), /could not be stored/);
});

test("only a signed, persisted delivery is projected, and durable provider retries reuse the original message", async () => {
  const f = fixture(), { createHmac } = require("node:crypto");
  const secret = "test-webhook-secret";
  let persisted = false, writes = 0;
  const api = load("app/api/gencouv/resend-webhook/route.ts", {
    "next/server": { NextResponse: { json: (body, options = {}) => ({ body, status: options.status || 200 }) } },
    "@/lib/supabase/admin": { createAdminClient: () => f.admin },
    "@/lib/runtime/verified-communication-usage": { observeResendDelivery: async (db, _organization, eventId, emailId) => {
      assert.equal(persisted, true);
      return observeResendDelivery(db, org, eventId, emailId);
    } },
    "@/lib/gencouv-resend-signature": load("lib/gencouv-resend-signature.ts"),
    "@/lib/fluxknight-mail": { resendApi: () => { throw Error("No outbound requests in this test"); } },
    "@/lib/gencouv-admin": { GENCOUV_SENDERS: new Set(["info@gencouv.com"]) },
    "@/lib/supabase-server-rest": { supabaseServerRequest: async (path) => {
      assert.equal(path, "rpc/gencouv_apply_delivery_event"); writes++;
      persisted = true;
      return { applied: true };
    } },
  }, "", { process: { env: { GENCOUV_RESEND_WEBHOOK_SECRET: "whsec_" + Buffer.from(secret).toString("base64") } }, Error });
  const raw = JSON.stringify({ type: "email.delivered", data: { email_id: "email1", from: "info@gencouv.com" } });
  const ts = String(Math.floor(Date.now()/1000)), sig = createHmac("sha256",secret).update(`e1.${ts}.${raw}`).digest("base64");
  const req = signature => new Request("https://example.test/webhook", { method: "POST", body: raw, headers: { "svix-id":"e1", "svix-timestamp":ts, "svix-signature":signature } });
  assert.equal((await api.POST(req("v1,invalid"))).status, 401);
  assert.equal(writes, 0);
  assert.equal((await api.POST(req("v1," + sig))).status, 200);
  assert.equal((await api.POST(req("v1," + sig))).status, 200);
  assert.equal(writes, 2);
  assert.equal(f.writes.size, 1);
});
