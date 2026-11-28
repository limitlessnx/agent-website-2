import { assertOrganizationOwner, getOrganizationAccessContext } from "@/lib/organization-membership";
import { getOrganizationDisplayName } from "@/lib/organization-display-name";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { supabaseRest } from "@/lib/supabase-server-rest";
import { getPublicPlan } from "@/lib/payments/catalog";
import { currencyForRegion, resolveCheckoutBillingRegion } from "@/lib/payments/region";
import { flutterwaveRequest } from "@/lib/payments/flutterwave";
import { getClientSession } from "@/lib/client-auth";


export const dynamic = "force-dynamic";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type CheckoutSession = {
  id: string;
  tx_ref: string;
  plan_slug: string;
  billing_type: "setup" | "subscription";
  billing_region: "NG" | "INTERNATIONAL";
  currency: "NGN" | "USD";
  amount: number;
  recurring_amount: number | null;
  customer_name: string;
  customer_email: string;
  customer_phone: string | null;
};

type FlutterwavePaymentResponse = { status: string; message: string; data?: { id?: number; link?: string } };

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const planSlug = typeof body?.planSlug === "string" ? body.planSlug.trim() : "";
    const billingType = "subscription" as const;
    const clientSession = await getClientSession();
    if (clientSession) {
      if (clientSession.isAdminPreview) return NextResponse.json({ error: "Tenant preview is read-only." }, { status: 403 });
      try { assertOrganizationOwner(await getOrganizationAccessContext(clientSession.organizationId, clientSession.userId)); } catch { return NextResponse.json({ error: "Only the organization owner can manage billing." }, { status: 403 }); }
    }
    if (clientSession) {
      const current = await supabaseRest<Array<{ status: string; provider_subscription_id: string | null }>>(
        `organization_subscriptions?select=status,provider_subscription_id&organization_id=eq.${encodeURIComponent(clientSession.organizationId)}&status=in.(active,past_due,grace_period,suspended,pending)&limit=10`,
      );
      if (current.some(subscription => subscription.status !== "pending" || subscription.provider_subscription_id)) return NextResponse.json({ error: "Your organization already has a paid subscription. Contact billing to change its recurring plan safely." }, { status: 409 });
    }
    const customerName = typeof body?.customer?.name === "string" && body.customer.name.trim()
      ? body.customer.name.trim()
      : clientSession ? await getOrganizationDisplayName(clientSession.organizationId) : "Fluxknight Client";
    if (body?.currency && body.currency !== "NGN" && body.currency !== "USD") {
      return NextResponse.json({ error: "Choose a supported billing currency." }, { status: 400 });
    }
    const customerPhone = typeof body?.customer?.phone === "string" ? body.customer.phone.trim() : null;
    const customerEmail = clientSession?.email || (typeof body?.customer?.email === "string" ? body.customer.email.trim().toLowerCase() : "");

    if (!planSlug || !emailPattern.test(customerEmail)) {
      return NextResponse.json({ error: "Plan and a valid customer email are required." }, { status: 400 });
    }

    const region = resolveCheckoutBillingRegion(request.headers);
    const currency = currencyForRegion(region);
    if (body?.currency && body.currency !== currency) return NextResponse.json({ error: "Your pricing region changed. Refresh checkout to review the current amount." }, { status: 409 });
    const plan = await getPublicPlan(planSlug, region);
    if (!plan) return NextResponse.json({ error: currency === "USD" ? "This international price is not configured yet." : "That plan is unavailable." }, { status: 409 });
    if (plan.custom) return NextResponse.json({ error: "Business+ requires a custom configuration before payment." }, { status: 409 });

    const paymentPlanId = Number((plan.metadata?.flutterwave_payment_plans as Record<string, unknown> | undefined)?.[currency.toLowerCase()]);
    if (billingType === "subscription" && !paymentPlanId) {
      return NextResponse.json({ error: "Recurring billing is not configured for this plan yet. Complete payment-plan provisioning first." }, { status: 409 });
    }


    const txRef = `FK-${plan.slug}-${crypto.randomUUID()}`;
    const amount = plan.recurringFee;
    const recurringAmount = plan.recurringFee;
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || process.env.FLUXKNIGHT_APP_URL || "https://www.fluxknight.space").replace(/\/$/, "");

    const inserted = await supabaseRest<CheckoutSession[]>("checkout_sessions", {
      method: "POST",
      body: JSON.stringify({
        tx_ref: txRef,
        plan_slug: plan.slug,
        billing_type: billingType,
        billing_region: region,
        currency,
        amount,
        recurring_amount: recurringAmount,
        customer_name: customerName,
        customer_email: customerEmail,
        customer_phone: customerPhone,
        organization_id: clientSession?.organizationId || null,
        provider: "flutterwave",
        metadata: {
          source: clientSession ? "fluxknight_client_marketplace" : "fluxknight_public_pricing",
          currency_locked: true,
          organization_id: clientSession?.organizationId || null,
          billing_model: "monthly_only",
        },
      }),
    });

    const session = inserted[0];
    if (!session) throw new Error("Unable to create checkout session.");

    const description = `${plan.name} monthly subscription · no installation fee`;

    const payload: Record<string, unknown> = {
      tx_ref: txRef,
      amount,
      currency,
      redirect_url: `${siteUrl}/api/payments/callback`,
      customer: { email: customerEmail, name: customerName, phonenumber: customerPhone || undefined },
      payment_options: "card",
      configurations: { session_duration: 30, max_retry_attempt: 5 },
      customizations: { title: "Fluxknight AI Automation", description },
      meta: {
        fluxknight_session_id: session.id,
        plan_slug: plan.slug,
        billing_type: billingType,
        billing_region: region,
        organization_id: clientSession?.organizationId || null,
        billing_model: "monthly_only",
      },
    };
    if (billingType === "subscription") payload.payment_plan = paymentPlanId;

    try {
      const response = await flutterwaveRequest<FlutterwavePaymentResponse>("/payments", { method: "POST", body: JSON.stringify(payload) });
      const checkoutUrl = response.data?.link;
      if (!checkoutUrl) throw new Error("Flutterwave did not return a checkout link.");
      await supabaseRest(`checkout_sessions?tx_ref=eq.${encodeURIComponent(txRef)}`, { method: "PATCH", body: JSON.stringify({ checkout_url: checkoutUrl, provider_payload: response }) });
      return NextResponse.json({ checkoutUrl, txRef, region, currency, currencyLocked: true, authenticated: Boolean(clientSession), billingType: "subscription", monthlyAmount: amount });
    } catch (error) {
      await supabaseRest(`checkout_sessions?tx_ref=eq.${encodeURIComponent(txRef)}`, { method: "PATCH", body: JSON.stringify({ status: "failed", provider_payload: { error: String(error) } }) }).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    console.error("[payments/create]", error);
    return NextResponse.json({ error: "Unable to initialize payment." }, { status: 500 });
  }
}
