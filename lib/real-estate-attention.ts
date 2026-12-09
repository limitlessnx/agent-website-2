import { createAdminClient } from "@/lib/supabase/admin";
import { FOLLOWUP_OPEN_STATES, INSPECTION_REVIEW_STATES, isDueFollowup, lagosDate, OPEN_INSTALLMENT_STATES } from "@/lib/real-estate-attention-policy";
import type { PaymentPlan } from "@/lib/limitless-payments";
import type { RealEstateInspection } from "@/lib/real-estate-inspections";

type Admin = ReturnType<typeof createAdminClient>;
export type AttentionCounts = { followups: number | null; inspections?: number | null; installments?: number | null };

function client(organizationId: string) {
  if (!organizationId || organizationId.startsWith("unavailable:")) throw new Error("Active organization is required.");
  return createAdminClient();
}

function inspectionQuery(admin: Admin, organizationId: string) {
  return admin.from("real_estate_inspections").select("*", { count: "exact" })
    .eq("organization_id", organizationId).in("status", [...INSPECTION_REVIEW_STATES]);
}

function installmentQuery(admin: Admin, organizationId: string) {
  return admin.from("payment_plans").select("*", { count: "exact" })
    .eq("organization_id", organizationId).eq("payment_type", "installment")
    .in("status", OPEN_INSTALLMENT_STATES).gt("outstanding_balance", 0).lt("next_due_date", lagosDate());
}

function readCount(result: { error: unknown; count: number | null }) {
  if (result.error || result.count === null) throw new Error("Action records are temporarily unavailable.");
  return result.count;
}

export async function listInspectionsToConfirm(organizationId: string, page = 1, size = 25) {
  const start = (page - 1) * size;
  const result = await inspectionQuery(client(organizationId), organizationId)
    .order("created_at", { ascending: false }).order("id").range(start, start + size - 1);
  return { count: readCount(result), rows: (result.data || []) as RealEstateInspection[] };
}

export async function listOverdueInstallments(organizationId: string, page = 1, size = 10) {
  const start = (page - 1) * size;
  const result = await installmentQuery(client(organizationId), organizationId)
    .order("next_due_date").order("id").range(start, start + size - 1);
  return { count: readCount(result), rows: (result.data || []) as PaymentPlan[] };
}

/** Read the complete matching set of step IDs before returning a badge; never count a capped history list. */
export async function listDueFollowupIds(organizationId: string, now = Date.now()) {
  const admin = client(organizationId);
  const size = 500;
  const ids: string[] = [];
  for (let start = 0; ; start += size) {
    const result = await admin.from("follow_ups").select("id,status,scheduled_at,sequence_id")
      .eq("organization_id", organizationId).in("status", FOLLOWUP_OPEN_STATES)
      .lte("scheduled_at", new Date(now).toISOString()).order("scheduled_at").order("id").range(start, start + size - 1);
    if (result.error) throw result.error;
    const steps = result.data || [];
    const sequenceIds = [...new Set(steps.flatMap(step => step.sequence_id ? [step.sequence_id as string] : []))];
    const sequences = new Map<string, { status: string; consent_state: string }>();
    for (let i = 0; i < sequenceIds.length; i += 100) {
      const result = await admin.from("limitless_maia_followup_sequences").select("id,status,consent_state")
        .eq("organization_id", organizationId).in("id", sequenceIds.slice(i, i + 100));
      if (result.error) throw result.error;
      for (const sequence of result.data || []) sequences.set(sequence.id, sequence);
    }
    for (const step of steps) {
      if (isDueFollowup(step, sequences.get(step.sequence_id), now)) ids.push(step.id);
    }
    if (steps.length < size) return ids;
    if (start + size >= 10_000) throw new Error("Too many follow-ups to verify a complete count.");
  }
}

export async function getRealEstateAttention(organizationId: string, access: { appointments: boolean; financial: boolean }): Promise<AttentionCounts> {
  const [followups, inspections, installments] = await Promise.all([
    listDueFollowupIds(organizationId).then(ids => ids.length).catch(() => null),
    access.appointments ? listInspectionsToConfirm(organizationId, 1, 1).then(result => result.count).catch(() => null) : undefined,
    access.financial ? listOverdueInstallments(organizationId, 1, 1).then(result => result.count).catch(() => null) : undefined,
  ]);
  return { followups, inspections, installments };
}

export function attentionPage(value: string | undefined) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 && page <= 100_000 ? page : 1;
}
