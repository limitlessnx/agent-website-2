import { supabaseRest } from "@/lib/supabase-server-rest";
export type AdminOnboardingSummary = { status?: string; trialEndsAt?: string | null; balance?: number; allowance?: number; lastActivity?: string };
export async function getAdminOnboardingSummaries(ids: string[]) {
  const summaries = new Map<string, AdminOnboardingSummary>();
  if (!ids.length) return summaries;
  const filter = ids.filter(id => /^[a-f\d-]{36}$/i.test(id)).join(",");
  if (!filter) return summaries;
  const [subscriptions, wallets, activity] = await Promise.all([
    supabaseRest<Array<{ organization_id: string; status: string; trial_ends_at: string | null }>>(`organization_subscriptions?select=organization_id,status,trial_ends_at&organization_id=in.(${filter})&order=updated_at.desc`),
    supabaseRest<Array<{ organization_id: string; balance: number; monthly_allowance: number }>>(`flux_credit_wallets?select=organization_id,balance,monthly_allowance&organization_id=in.(${filter})`),
    supabaseRest<Array<{ organization_id: string; created_at: string }>>(`audit_logs?select=organization_id,created_at&organization_id=in.(${filter})&action=like.onboarding.*&order=created_at.desc&limit=1000`),
  ]);
  for (const sub of subscriptions) if (!summaries.has(sub.organization_id)) summaries.set(sub.organization_id, { status: sub.status, trialEndsAt: sub.trial_ends_at });
  for (const wallet of wallets) summaries.set(wallet.organization_id, { ...summaries.get(wallet.organization_id), balance: wallet.balance, allowance: wallet.monthly_allowance });
  for (const event of activity) {
    const summary = summaries.get(event.organization_id) || {};
    if (!summary.lastActivity) { summary.lastActivity = event.created_at; summaries.set(event.organization_id, summary); }
  }
  return summaries;
}
