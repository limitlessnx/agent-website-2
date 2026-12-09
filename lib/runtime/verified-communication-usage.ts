import { createHash } from "node:crypto";
import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;
type Observation = "recorded" | "duplicate" | "unlinked" | "unmeasured" | "conflict";
type UsageType = "email_message" | "voice_seconds";

function reference(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 512 && /^[!-~]+$/.test(value);
}

function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
}

function observationId(organizationId: string, usageType: UsageType, source: string, id: string) {
  const digest = createHash("sha256").update(JSON.stringify(["fluxknight:verified-communication:v1", organizationId, usageType, source, id])).digest("hex");
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-8${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

async function recordObservation(admin: Admin, input: {
  organizationId: string; usageType: UsageType; source: string; recordId: string; quantity: number;
  metadata: Record<string, string>; agentId?: string; occurredAt?: string;
}): Promise<Observation> {
  const id = observationId(input.organizationId, input.usageType, input.source, input.recordId);
  const { error } = await admin.from("usage_ledger").insert({
    id, organization_id: input.organizationId, agent_id: input.agentId || null, usage_type: input.usageType,
    quantity: input.quantity, ...(input.occurredAt ? { occurred_at: input.occurredAt } : {}),
    metadata: { ...input.metadata, source: input.source, observation_record_id: input.recordId, cost_evidence: "unmeasured" },
  });
  if (!error) return "recorded";
  if (error.code !== "23505") throw new Error("Communication usage evidence could not be stored.");
  const prior = await admin.from("usage_ledger").select("quantity,metadata").eq("id", id)
    .eq("organization_id", input.organizationId).eq("usage_type", input.usageType).maybeSingle();
  if (prior.error || !prior.data) throw new Error("Communication usage replay evidence is unavailable.");
  return Number(prior.data.quantity) === input.quantity &&
    prior.data.metadata?.source === input.source &&
    prior.data.metadata?.observation_record_id === input.recordId ? "duplicate" : "conflict";
}

/** Only call behind the signed Resend webhook. Observe a persisted, exact delivery receipt, never a send or an open. */
export async function observeResendDelivery(admin: Admin, organizationId: string, eventId: string, providerEmailId: string): Promise<Observation> {
  if (!uuid(organizationId) || !reference(eventId) || !reference(providerEmailId)) return "unlinked";
  const event = await admin.from("gencouv_email_events").select("id,email_message_id,occurred_at")
    .eq("organization_id", organizationId).eq("provider", "resend").eq("provider_event_id", eventId)
    .eq("provider_email_id", providerEmailId).eq("event_type", "email.delivered").maybeSingle();
  if (event.error) throw new Error("Email delivery event evidence is unavailable.");
  if (!uuid(event.data?.id) || !uuid(event.data?.email_message_id)) return "unlinked";
  const message = await admin.from("gencouv_email_messages").select("id")
    .eq("organization_id", organizationId).eq("provider", "resend").eq("id", event.data.email_message_id)
    .eq("direction", "outbound").eq("provider_email_id", providerEmailId).maybeSingle();
  if (message.error) throw new Error("Email message evidence is unavailable.");
  if (!uuid(message.data?.id)) return "unlinked";
  return recordObservation(admin, { organizationId, usageType: "email_message", source: "resend_confirmed_delivery",
    recordId: message.data.id, quantity: 1, occurredAt: event.data.occurred_at,
    metadata: { provider: "resend", delivery_event_id: event.data.id, credit_link: "unlinked" } });
}

/** Only call behind the signed Meta webhook. Join the terminal measurement to an existing debit; do not modify it. */
export async function observeMaiaCallDuration(admin: Admin, input: {
  organizationId: string; agentId: string; phoneNumberId: string; callId: string; event: unknown; status: unknown; duration: unknown;
}): Promise<Observation> {
  if (input.event !== "terminate" || input.status !== "COMPLETED") return "unmeasured";
  const seconds = typeof input.duration === "number" ? input.duration :
    typeof input.duration === "string" && /^\d{1,5}$/.test(input.duration) ? Number(input.duration) : NaN;
  if (!Number.isInteger(seconds) || seconds <= 0 || seconds > 86400) return "unmeasured";
  if (!uuid(input.organizationId) || !uuid(input.agentId) || !reference(input.callId) || !/^\d{1,32}$/.test(input.phoneNumberId)) return "unlinked";
  const result = await admin.from("flux_credit_ledger").select("id")
    .eq("organization_id", input.organizationId).eq("transaction_type", "usage")
    .eq("action_key", "leo_voice_minute").eq("source", "maia_whatsapp_calling")
    .eq("metadata->>call_id", input.callId).eq("metadata->>phone_number_id", input.phoneNumberId)
    .eq("metadata->>agent_id", input.agentId).lt("credit_delta", 0).limit(2);
  if (result.error) throw new Error("Voice credit link evidence is unavailable.");
  if (result.data?.length !== 1 || !uuid(result.data[0]?.id)) return "unlinked";
  return recordObservation(admin, { organizationId: input.organizationId, agentId: input.agentId,
    usageType: "voice_seconds", source: "meta_whatsapp_completed_call", recordId: result.data[0].id,
    quantity: seconds, metadata: { provider: "meta_whatsapp", duration_evidence: "provider_terminal_duration",
      flux_credit_ledger_id: result.data[0].id, credit_link: "ledger" } });
}
