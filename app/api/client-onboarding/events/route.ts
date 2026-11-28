import { NextResponse } from "next/server";
import { getClientSession } from "@/lib/client-auth";
import { recordOnboardingMilestone } from "@/lib/onboarding-analytics";
import { getClientOnboardingProfile } from "@/lib/client-workspace-onboarding";

export async function POST(request: Request) {
  const session = await getClientSession();
  if (!session || session.isAdminPreview) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (session.role !== "owner") return NextResponse.json({ error: "Owner access required." }, { status: 403 });
  if (request.headers.get("origin") && request.headers.get("origin") !== new URL(request.url).origin) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  const body = await request.json().catch(() => ({}));
  if (!["dashboard_accessed", "business_setup_started", "business_setup_completed"].includes(body.stage)) return NextResponse.json({ error: "Unsupported milestone." }, { status: 400 });
  if (body.stage === "business_setup_completed") {
    const profile = await getClientOnboardingProfile(session.organizationId);
    if (!profile?.completed_at || profile.status === "in_progress") return NextResponse.json({ error: "Setup has not been completed." }, { status: 409 });
  }
  await recordOnboardingMilestone(body.stage, session.userId, session.organizationId);
  return NextResponse.json({ ok: true });
}
