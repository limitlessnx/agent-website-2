import { NextResponse } from "next/server";
import { getClientSession } from "@/lib/client-auth";
import { assertOrganizationOwner, getOrganizationAccessContext } from "@/lib/organization-membership";
import { previewMaiaOnboarding } from "@/lib/ai/maia-runtime";
import { recordOnboardingMilestone } from "@/lib/onboarding-analytics";

export const maxDuration = 60;
export async function POST(request: Request) {
  const session = await getClientSession();
  if (!session || session.isAdminPreview) return NextResponse.json({ error: "Owner sign-in required." }, { status: 401 });
  try { assertOrganizationOwner(await getOrganizationAccessContext(session.organizationId, session.userId)); }
  catch { return NextResponse.json({ error: "Only the organization owner can run this preview." }, { status: 403 }); }
  if (request.headers.get("origin") && request.headers.get("origin") !== new URL(request.url).origin) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  const body = await request.json().catch(() => ({}));
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (message.length < 2 || message.length > 2000 || !/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(body.request_id || "")) return NextResponse.json({ error: "Enter a question of 2–2,000 characters." }, { status: 400 });
  try {
    const preview = await previewMaiaOnboarding({ organizationId: session.organizationId, message, requestId: body.request_id });
    await recordOnboardingMilestone("maia_tested", session.userId, session.organizationId);
    return NextResponse.json(preview);
  } catch (error) {
    console.error("Maia onboarding preview unavailable", { kind: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: "This preview could not be completed. Your saved setup is safe. Check your Flux Credits and try refreshing before another attempt." }, { status: 503 });
  }
}
