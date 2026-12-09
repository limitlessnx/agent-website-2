import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;
export type LeoWorkflowExecutionCounts = {
  succeeded: number;
  failed: number;
  terminal: number;
};
const WINDOW_MS = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function getLeoWorkflowExecutionCounts(admin: Admin, now: Date, organizationId?: string): Promise<LeoWorkflowExecutionCounts | null> {
  if (!Number.isFinite(now.getTime()) || (organizationId !== undefined && !UUID.test(organizationId))) return null;
  const end = now.toISOString();
  const start = new Date(now.getTime() - WINDOW_MS).toISOString();
  async function count(statuses: string[]) {
    // Counts only: do not fetch payloads or use a globally truncated list.
    let query = admin.from("workflow_runs").select("id,workflow_registry!inner(environment)", { count: "exact", head: true })
      .eq("workflow_registry.environment", "production")
      .gte("created_at", start).lte("created_at", end).in("status", statuses);
    if (organizationId !== undefined) {
      // Canonical ID wins; use an exact legacy UUID only when it is absent.
      query = query.or(`organization_uuid.eq.${organizationId},and(organization_uuid.is.null,organization_id.eq.${organizationId})`);
    }
    const result = await query;
    return !result.error && typeof result.count === "number" && Number.isSafeInteger(result.count) && result.count >= 0 ? result.count : null;
  }
  try {
    const [succeeded, failed] = await Promise.all([count(["succeeded"]), count(["failed", "timed_out"])]);
    if (succeeded === null || failed === null || !Number.isSafeInteger(succeeded + failed)) return null;
    return { succeeded, failed, terminal: succeeded + failed };
  } catch {
    return null;
  }
}
