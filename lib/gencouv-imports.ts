export type GencouvImport = {
  id: string; filename: string; uploaded_at: string; total: number;
  new_contacts: number; existing_contacts: number; available: boolean;
};
export type GencouvImportRun = {
  id: string; status: string; started_at: string; records_read: number; records_written: number;
  metadata?: Record<string, unknown> | null;
};

export function summarizeGencouvImport(run: GencouvImportRun): GencouvImport {
  const metadata = run.metadata || {};
  const result = (metadata.result || {}) as Record<string, unknown>;
  const knownMembers = Array.isArray(metadata.contact_ids);
  const completeLegacy = result.already_saved === 0 && result.imported === run.records_read;
  return {
    id: run.id, filename: String(metadata.filename || "Contact upload"), uploaded_at: run.started_at,
    total: run.records_read || 0, new_contacts: Number(result.imported ?? run.records_written ?? 0),
    existing_contacts: Number(result.already_saved || 0),
    available: run.status === "completed" && run.records_read > 0 && (knownMembers || completeLegacy),
  };
}

export function gencouvUploadLabel(upload: GencouvImport) {
  return `${upload.filename} · ${new Date(upload.uploaded_at).toLocaleString()} · ${upload.total} contacts`;
}
