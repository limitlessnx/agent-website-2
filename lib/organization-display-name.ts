import { supabaseRest } from "@/lib/supabase-server-rest";

export async function getOrganizationDisplayName(organizationId: string) {
  const rows = await supabaseRest<Array<{ name: string }>>(
    `organizations?select=name&id=eq.${encodeURIComponent(organizationId)}&limit=1`,
  );
  return rows[0]?.name || "Your organization";
}
