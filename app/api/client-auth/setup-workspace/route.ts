import { organizationIndustries } from "@/lib/organization-industries";
import { NextRequest, NextResponse } from "next/server";
import { activateClientBasicTrial, provisionClientWorkspace } from "@/lib/client-onboarding";
import { createClient } from "@/lib/supabase/server";
import {
  getPendingClientSetupSession,
  getClientAccountMode,
  setClientAccountMode,
  getPrimaryMembership,
  setClientSession,
  setPendingClientSetupSession,
} from "@/lib/client-auth";

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
}

function safeInternalPath(value: unknown, fallback: string) {
  const path = String(value || "").trim();
  if (!path.startsWith("/") || path.startsWith("//")) return fallback;
  try {
    const url = new URL(path, "https://fluxknight.local");
    if (url.origin !== "https://fluxknight.local") return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

export async function POST(request: NextRequest) {
  try {
    let pending = await getPendingClientSetupSession();
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    const user = data.user;
    const email = String(user?.email || "").trim().toLowerCase();
    if (error || !user?.id || !email || !user.email_confirmed_at) {
      return NextResponse.json({ error: "Verify your email and sign in before creating a workspace." }, { status: 401 });
    }
    if (pending && pending.userId !== user.id) {
      return NextResponse.json({ error: "Your workspace setup session belongs to another account. Sign in again." }, { status: 401 });
    }
    let accountMode = await getClientAccountMode(user.id);
    if (!accountMode && (pending?.trialPlan === "basic" || user.user_metadata?.trial_plan === "basic") && !pending?.invitationToken) {
      await setClientAccountMode(user.id, "organization");
      accountMode = "organization";
    }
    if (!pending) {
      if (accountMode !== "organization") {
        return NextResponse.json({ error: "Choose Organization owner before creating a workspace." }, { status: 409 });
      }
      pending = { userId: user.id, email, nextPath: "/portal", trialPlan: user.user_metadata?.trial_plan === "basic" ? "basic" : "", issuedAt: Date.now() };
      await setPendingClientSetupSession(pending);
    } else {
      pending = { ...pending, email };
    }
    if (pending.invitationToken) {
      return NextResponse.json(
        { error: "This account is joining by invitation. Ask the organization owner to resend the invitation instead of creating a workspace." },
        { status: 409 },
      );
    }
    if (accountMode === "manager") {
      return NextResponse.json({ error: "Manager accounts join an existing organization using its Access ID." }, { status: 403 });
    }
    if (!accountMode && pending.nextPath === "/account/choose-mode") {
      return NextResponse.json({ error: "Choose Organization owner before creating a workspace." }, { status: 409 });
    }

    const rawBody = await request.json().catch(() => ({}));
    const body = rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? rawBody as Record<string, unknown>
      : {};
    const companyName = String(body.company_name || "").trim();
    const industrySlug = String(body.industry_slug || "").trim();
    const companySlug = slugify(String(body.company_slug || companyName));

    if (companyName.length < 2 || companyName.length > 120) {
      return NextResponse.json({ error: "Organization name must be between 2 and 120 characters." }, { status: 400 });
    }
    if (!companySlug) {
      return NextResponse.json({ error: "A valid organization name is required." }, { status: 400 });
    }
    if (!organizationIndustries.some(industry => industry.slug === industrySlug)) {
      return NextResponse.json({ error: "Choose a valid business type." }, { status: 400 });
    }

    const existing = await getPrimaryMembership(pending.userId);
    if (existing && existing.role !== "owner") return NextResponse.json({error:"Existing membership does not permit workspace creation."},{status:403});
    const provisioned = !existing ? await provisionClientWorkspace({
      userId: pending.userId,
      organizationName: companyName,
      organizationSlug: companySlug,
      industrySlug,
      businessEmail: pending.email,
      startTrial: pending.trialPlan === "basic",
    }) : null;

    const trial = existing && pending.trialPlan === "basic" ? await activateClientBasicTrial(existing.organizationId) : provisioned?.trial;
    const membership = existing || await getPrimaryMembership(pending.userId);
    if (!membership) {
      throw new Error("Workspace membership could not be loaded after setup.");
    }

    await setClientSession({
      userId: pending.userId,
      email: pending.email,
      organizationId: membership.organizationId,
      organizationSlug: membership.organizationSlug,
      membershipId: membership.membershipId,
      role: membership.role,
      issuedAt: Date.now(),
    });

    const redirectTo = new URL(safeInternalPath(pending.txRef ? "/onboarding" : "/portal", "/portal"), "https://fluxknight.local");
    if (pending.txRef) redirectTo.searchParams.set("tx_ref", pending.txRef);
    if (pending.trialPlan) redirectTo.searchParams.set("trial_plan", pending.trialPlan);

    return NextResponse.json({
      ok: true,
      organization_slug: membership.organizationSlug,
      trial,
      redirect_to: `${redirectTo.pathname}${redirectTo.search}`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to finish workspace setup.";
    const status = /already|duplicate|exists|membership/i.test(message) ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
