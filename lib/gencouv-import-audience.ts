import type { SupabaseClient } from "@supabase/supabase-js";
import { GENCOUV_UUID, GencouvRequestError } from "@/lib/gencouv-admin";
import { summarizeGencouvImport, type GencouvImportRun } from "@/lib/gencouv-imports";

/** Resolve an exact saved upload; an unavailable upload never falls back to all CRM contacts. */
export async function resolveGencouvImportAudience(db: SupabaseClient, organizationId: string, batchId: string) {
  if (!GENCOUV_UUID.test(batchId)) throw new GencouvRequestError("Choose a valid uploaded list.");
  const result = await db.from("gencouv_sync_runs")
    .select("id,status,records_read,records_written,metadata,started_at")
    .eq("organization_id", organizationId).eq("id", batchId)
    .eq("source", "dashboard").eq("metadata->>import_kind", "document_import").maybeSingle();
  if (result.error) throw new GencouvRequestError("Uploaded list is temporarily unavailable. Retry this list.", 503);
  if (!result.data) throw new GencouvRequestError("Uploaded list not found in Gencouv.", 404);
  const run = result.data as GencouvImportRun;
  const upload = summarizeGencouvImport(run);
  if (!upload.available) throw new GencouvRequestError("This older upload has incomplete membership. Re-upload its document to review its exact contacts.", 409);
  const stored = run.metadata?.contact_ids;
  let ids: string[];
  if (Array.isArray(stored)) {
    if (stored.length > 500 || stored.length !== run.records_read || stored.some(id => typeof id !== "string" || !GENCOUV_UUID.test(id)) || new Set(stored).size !== stored.length)
      throw new GencouvRequestError("Uploaded list membership needs review. Re-upload the document.", 409);
    ids = stored as string[];
  } else {
    // Older all-new imports have an exact existing contact attribution. Preserve its original date.
    const contacts = await db.from("crm_customers").select("id").eq("organization_id", organizationId)
      .eq("metadata->>import_batch_id", batchId).limit(501);
    if (contacts.error) throw new GencouvRequestError("Could not load this uploaded list.", 503);
    ids = (contacts.data || []).map(row => String(row.id));
    if (ids.length !== run.records_read) throw new GencouvRequestError("This older upload cannot be reconstructed completely. Re-upload its document to review the exact list.", 409);
  }
  return { ids, upload };
}
