import { supabaseRest } from "@/lib/supabase-server-rest";
import { getPublicPlan } from "@/lib/payments/catalog";
import { flutterwaveRequest } from "@/lib/payments/flutterwave";
import type { BillingRegion } from "@/lib/payments/region";

type PaidCheckoutSession = {
  id: string;
  plan_slug: string;
  billing_region: BillingRegion;
  organization_id: string | null;
  tx_ref: string;
};

type VerifiedPayment = {
  id?: number;
  tx_ref: string;
  status: string;
  amount: number;
  currency: string;
  flw_ref?: string;
  customer?: { id?: number | string; email?: string };
};

type CurrentSubscription = {
  id: string;
  plan_id: string;
  status: string;
  trial_ends_at: string | null;
  metadata: Record<string, unknown> | null;
};

/**
 * Activates an initial paid plan for a free workspace or converts its Basic trial.
 * The existing organization and all tenant data remain untouched.
 * Safe to retry: a checkout reference is stored on the subscription as the idempotency key.
 */
export async function activatePaidTrialSubscription(
  session: PaidCheckoutSession,
  payment: VerifiedPayment,
) {
  if (!session.organization_id) return { upgraded: false, reason: "no_existing_organization" };
  if (payment.status !== "successful" || payment.tx_ref !== session.tx_ref) {
    throw new Error("Payment is not verified for this checkout session.");
  }

  const plan = await getPublicPlan(session.plan_slug, session.billing_region);
  if (!plan || plan.custom) throw new Error("The paid billing plan could not be resolved.");
  const expectedCurrency = session.billing_region === "NG" ? "NGN" : "USD";
  if (payment.currency !== expectedCurrency || Number(payment.amount) < Number(plan.recurringFee)) {
    throw new Error("Verified payment amount or currency does not match the selected monthly plan.");
  }

  const rows = await supabaseRest<CurrentSubscription[]>(
    `organization_subscriptions?select=id,plan_id,status,trial_ends_at,metadata&organization_id=eq.${encodeURIComponent(session.organization_id)}&status=in.(trialing,active,pending)&order=updated_at.desc&limit=1`,
  );
  const current = rows[0];

  const metadata = current?.metadata || {};
  if (current && metadata.paid_checkout_session_id === session.id) {
    await supabaseRest("rpc/sync_flux_credit_wallet_from_subscription", {
      method: "POST", body: JSON.stringify({ target_subscription_id: current.id }),
    });
    return { upgraded: true, alreadyApplied: true, subscriptionId: current.id };
  }
  if (current && current.status !== "pending" && (current.status !== "trialing" || metadata.trial_type !== "basic_free_trial")) {
    throw new Error("The existing subscription is not an eligible Basic free trial. No organization changes were made.");
  }

  const paymentPlanId = String(
    (plan.metadata?.flutterwave_payment_plans as Record<string, unknown> | undefined)?.[
      session.billing_region === "NG" ? "ngn" : "usd"
    ] || "",
  );
  if (!paymentPlanId) {
    throw new Error("The Flutterwave payment plan ID is not configured for this billing region.");
  }

  const providerSubscriptions = await flutterwaveRequest<{
    status: string;
    data?: Array<{
      id: number | string;
      amount?: number;
      status?: string;
      customer?: { customer_email?: string; email?: string };
      plan?: number | string | { id?: number | string };
    }>;
  }>(
    `/subscriptions?transaction_id=${encodeURIComponent(String(payment.id || ""))}&plan=${encodeURIComponent(paymentPlanId)}`,
  );
  const paymentEmail = String(payment.customer?.email || "").trim().toLowerCase();
  if (!paymentEmail || !payment.id) throw new Error("Verified payment identity is incomplete.");
  const matchingProviderSubscriptions = (providerSubscriptions.data || []).filter((item) => {
    const providerEmail = String(item.customer?.customer_email || item.customer?.email || "").trim().toLowerCase();
    const providerPlanId = typeof item.plan === "object" ? String(item.plan?.id || "") : String(item.plan || "");
    return providerEmail === paymentEmail && providerPlanId === paymentPlanId && item.status === "active";
  });
  if (matchingProviderSubscriptions.length !== 1) {
    throw new Error("Flutterwave did not return exactly one subscription for the verified initial payment and plan. The tenant trial was not converted.");
  }
  const providerSubscriptionId = String(matchingProviderSubscriptions[0].id);
  if (!providerSubscriptionId) throw new Error("Flutterwave returned a subscription without an ID.");

  return supabaseRest<{ upgraded: boolean; alreadyApplied: boolean; subscriptionId: string }>(
    "rpc/activate_initial_flutterwave_checkout",
    { method: "POST", body: JSON.stringify({
      target_checkout_session_id: session.id, expected_organization_id: session.organization_id,
      verified_payment: {
        status: payment.status, tx_ref: payment.tx_ref, currency: payment.currency, amount: payment.amount,
        customer_email: paymentEmail, plan_id: plan.id, plan_code: plan.metadata.plan_code,
        monthly_credits: plan.metadata.monthly_credits, payment_plan_id: paymentPlanId,
        provider_subscription_id: providerSubscriptionId,
        provider_customer_id: payment.customer?.id ? String(payment.customer.id) : null,
        provider_transaction_id: payment.id ? String(payment.id) : null,
        provider_reference: payment.flw_ref || null,
      },
    }) },
  );
}
