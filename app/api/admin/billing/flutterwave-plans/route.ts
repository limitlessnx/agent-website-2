import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-auth";
import { provisionFlutterwaveMonthlyPlans } from "@/lib/payments/flutterwave-plans";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const adminSession = await getAdminSession();
  if (!adminSession) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host")) {
    return NextResponse.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  }

  // Require an explicit confirmation phrase to prevent accidental creation from generic admin requests.
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.confirm !== "CREATE_FLUXKNIGHT_MONTHLY_PLANS") {
    return NextResponse.json({ error: "Explicit provisioning confirmation is required." }, { status: 400 });
  }

  try {
    const results = await provisionFlutterwaveMonthlyPlans();

    return NextResponse.json({
      ok: true,
      message: "Monthly Flutterwave plans are provisioned and linked to the billing catalog.",
      plans: results,
      provisionedBy: adminSession.email,
    });
  } catch (error) {
    console.error("[admin/flutterwave-plan-provisioning]", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to provision monthly payment plans." },
      { status: 500 },
    );
  }
}
