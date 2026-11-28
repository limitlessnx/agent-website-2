import { supabaseRest } from "@/lib/supabase-server-rest";
import { flutterwaveRequest } from "@/lib/payments/flutterwave";

type BillingPlanRow = {
  id: string;
  slug: string;
  name: string;
  recurring_fee: number;
  billing_interval: string;
  metadata: Record<string, unknown> | null;
};

type FlutterwavePlan = {
  id: number;
  name: string;
  amount: number | string;
  interval: string;
  duration: number;
  status: string;
  currency: string;
};

type FlutterwavePlansResponse = {
  status: string;
  data?: FlutterwavePlan[];
  meta?: { page_info?: { total_pages?: number } };
};

type FlutterwaveCreateResponse = {
  status: string;
  data?: FlutterwavePlan;
};

const PLAN_DEFINITIONS = [
  { slug: "whatsapp-ai-starter", label: "Basic", currency: "NGN", amount: 50000, key: "ngn" },
  { slug: "whatsapp-ai-starter", label: "Basic", currency: "USD", amount: 200, key: "usd" },
  { slug: "ai-call-receptionist", label: "Plus", currency: "NGN", amount: 100000, key: "ngn" },
  { slug: "ai-call-receptionist", label: "Plus", currency: "USD", amount: 350, key: "usd" },
  { slug: "ai-front-desk-suite", label: "Business", currency: "NGN", amount: 250000, key: "ngn" },
  { slug: "ai-front-desk-suite", label: "Business", currency: "USD", amount: 700, key: "usd" },
] as const;

function isMatchingPlan(plan: FlutterwavePlan, expected: (typeof PLAN_DEFINITIONS)[number], name: string) {
  return (
    plan.status === "active" &&
    plan.name === name &&
    String(plan.currency).toUpperCase() === expected.currency &&
    String(plan.interval).toLowerCase() === "monthly" &&
    Number(plan.amount) === expected.amount &&
    Number(plan.duration || 0) === 0
  );
}

async function findExistingPlan(expected: (typeof PLAN_DEFINITIONS)[number], name: string) {
  for (let page = 1; page <= 10; page += 1) {
    const response = await flutterwaveRequest<FlutterwavePlansResponse>(
      `/payment-plans?currency=${expected.currency}&interval=monthly&status=active&page=${page}`,
    );
    const matches = (response.data || []).filter((plan) => isMatchingPlan(plan, expected, name));
    if (matches.length > 1) throw new Error("Multiple matching provider plans require reconciliation.");
    if (matches[0]) return matches[0];
    const totalPages = Number(response.meta?.page_info?.total_pages || 1);
    if (page >= totalPages) break;
    if (page === 10) throw new Error("Provider plan listing is incomplete. No new plan was created.");
  }
  return null;
}

export async function provisionFlutterwaveMonthlyPlans() {
    const rows = await supabaseRest<BillingPlanRow[]>(
      "billing_plans?select=id,slug,name,recurring_fee,billing_interval,metadata&slug=in.(whatsapp-ai-starter,ai-call-receptionist,ai-front-desk-suite)&status=eq.active",
    );
    const planBySlug = new Map(rows.map((row) => [row.slug, row]));
    const results: Array<{ slug: string; currency: string; planId: number; reused: boolean }> = [];

    for (const definition of PLAN_DEFINITIONS) {
      const row = planBySlug.get(definition.slug);
      if (!row) throw new Error(`Active billing plan not found: ${definition.slug}`);

      if (row.billing_interval !== "monthly" || row.metadata?.public_catalog !== true ||
        Number(definition.currency === "NGN" ? row.recurring_fee : (row.metadata.international as { recurring_fee?: unknown })?.recurring_fee) !== definition.amount) {
        throw new Error("The active catalogue price does not match the approved monthly amount for " + definition.label);
      }
      const metadata = { ...(row.metadata || {}) };
      const planIds = { ...((metadata.flutterwave_payment_plans as Record<string, unknown> | undefined) || {}) };
      const existingId = Number(planIds[definition.key] || 0);
      const expectedName = `Fluxknight ${definition.label} Monthly (${definition.currency})`;
      let providerPlan: FlutterwavePlan | null = null;
      let reused = false;

      if (existingId) {
        const verified = await flutterwaveRequest<{ status: string; data?: FlutterwavePlan }>(
          `/payment-plans/${existingId}`,
        );
        if (verified.data && isMatchingPlan(verified.data, definition, expectedName)) {
          providerPlan = verified.data;
          reused = true;
        } else {
          throw new Error(`Stored Flutterwave plan ID failed verification for ${definition.slug} / ${definition.currency}. No replacement was created.`);
        }
      } else {
        providerPlan = await findExistingPlan(definition, expectedName);
        if (providerPlan) {
          reused = true;
        } else {
          if (metadata.flutterwave_provisioning_pending) {
            throw new Error("A previous provider-plan creation needs reconciliation. No duplicate was created.");
          }
          const claimedMetadata = { ...metadata, flutterwave_provisioning_pending: { currency: definition.currency, name: expectedName } };
          const claimed = await supabaseRest<BillingPlanRow[]>(
            `billing_plans?id=eq.${encodeURIComponent(row.id)}&metadata=eq.${encodeURIComponent(JSON.stringify(row.metadata || {}))}`,
            { method: "PATCH", body: JSON.stringify({ metadata: claimedMetadata }) },
          );
          if (claimed.length !== 1) throw new Error("Monthly plan provisioning is already running. Refresh before retrying.");
          row.metadata = claimedMetadata;
          const created = await flutterwaveRequest<FlutterwaveCreateResponse>("/payment-plans", {
            method: "POST",
            body: JSON.stringify({
              name: expectedName,
              amount: definition.amount,
              currency: definition.currency,
              interval: "monthly",
            }),
          });
          const verified = created.data?.id ? await flutterwaveRequest<FlutterwaveCreateResponse>("/payment-plans/" + created.data.id) : null;
          if (!verified?.data?.id || !isMatchingPlan(verified.data, definition, expectedName)) {
            throw new Error(`Flutterwave did not return a verifiable monthly plan for ${definition.slug} / ${definition.currency}.`);
          }
          providerPlan = verified.data;
        }
      }

      if (!providerPlan?.id) throw new Error(`Missing Flutterwave plan ID for ${definition.slug} / ${definition.currency}.`);

      if (Number(planIds[definition.key] || 0) !== providerPlan.id) {
        planIds[definition.key] = providerPlan.id;
        metadata.flutterwave_payment_plans = planIds;
        delete metadata.flutterwave_provisioning_pending;
        const saved = await supabaseRest<BillingPlanRow[]>(`billing_plans?id=eq.${encodeURIComponent(row.id)}&metadata=eq.${encodeURIComponent(JSON.stringify(row.metadata || {}))}`, {
          method: "PATCH",
          body: JSON.stringify({ metadata }),
        });
        if (saved.length !== 1) throw new Error("Provider plan was verified but its mapping changed concurrently. Reconcile before retrying.");
        row.metadata = metadata;
      }

      results.push({
        slug: definition.slug,
        currency: definition.currency,
        planId: providerPlan.id,
        reused,
      });
    }

 return results;
}
