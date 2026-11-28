import { createHash } from "node:crypto";
import { supabaseRest } from "@/lib/supabase-server-rest";

export type OnboardingMilestone = "registration_started" | "account_created" | "email_verified" | "dashboard_accessed" | "business_setup_started" | "business_setup_completed" | "maia_tested";

/** First occurrence only. No names, addresses, form contents or provider credentials. */
export async function recordOnboardingMilestone(stage: OnboardingMilestone, userId: string, organizationId?: string) {
  if (!/^[a-f\d-]{36}$/i.test(userId)) return;
  const digest = createHash("sha256").update(`onboarding:${stage}:${organizationId || userId}`).digest("hex");
  const id = `${digest.slice(0, 8)}-${digest.slice(8, 12)}-5${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
  try {
    await supabaseRest("audit_logs?on_conflict=id", {
      method: "POST", signal: AbortSignal.timeout(4000), headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify({ id, organization_id: organizationId || null, actor_user_id: userId,
        action: `onboarding.${stage}`, resource_type: organizationId ? "organization" : "user",
        resource_id: organizationId || userId, metadata: { stage, source: "universal_onboarding" } }),
    });
  } catch { console.warn("Onboarding milestone could not be recorded", { stage }); }
}
