"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import "./gencouv-marketing.css";
import { type GencouvImport } from "@/lib/gencouv-imports";

type Category = { id: string; name: string };
type Contact = { id: string; full_name: string | null; email: string; company_name: string | null; metadata?: { marketing_consent?: string; imported_at?: string }; created_at: string };
type Preview = { preview: true; total: number; new_contacts: number; existing_contacts: number; duplicates_in_file: number; invalid: number; named_contacts: number; unnamed_contacts: number; sample: Array<{ email: string; full_name: string }> };
const endpoint = "/api/dashboard/gencouv/contact-import";

export default function GencouvContactImport({ compact = false, onUseUpload }: { compact?: boolean; onUseUpload?: (upload: GencouvImport) => void }) {
  const batchId = useRef<string|null>(null);
  const submissionLock=useRef(false);
  const [history,setHistory]=useState<GencouvImport[]>([]);
  const [savedUpload,setSavedUpload]=useState<GencouvImport|null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [consentSource, setConsentSource] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading,setLoading]=useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
    const [contactResult, categoriesResult] = await Promise.all([
      fetch(endpoint, { cache: "no-store" }),
      fetch("/api/dashboard/gencouv/categories", { cache: "no-store" })
    ]);
    if (!contactResult.ok || !categoriesResult.ok) throw new Error("Unable to load Gencouv contacts and categories.");
    const contactData = await contactResult.json();
    const categoryData = await categoriesResult.json();
    setContacts(contactData.contacts || []);
    setHistory(contactData.history || []);
    if(contactData.history_unavailable)setError("Import history is temporarily unavailable.");
    setCategories(categoryData.categories || []);
    } finally {setLoading(false);}
  }, []);
  useEffect(() => { const timer=setTimeout(()=>void load().catch(e => setError(String(e.message))),0);return()=>clearTimeout(timer); }, [load]);

  async function submit(isPreview: boolean) {
    if (!file || submissionLock.current) return;
    submissionLock.current=true; batchId.current ||= crypto.randomUUID();
    setBusy(true); setError(""); setMessage("");
    const data = new FormData();
    data.set("file", file);
    data.set("batch_id",batchId.current);
    data.set("preview", String(isPreview));
    if (categoryId) data.set("category_id", categoryId);
    data.set("consent_confirmed", String(consentConfirmed));
    data.set("consent_source", consentSource);
    try {
      const response = await fetch(endpoint, { method: "POST", body: data });
      const result = await response.json();
      if (!response.ok && response.status !== 207) throw new Error(result.error || "Import failed.");
      if (isPreview) { setPreview(result); }
      else {
        setMessage(`${result.imported} saved; ${result.already_saved} already existed; ${result.failed} errors; ${result.names_added || 0} missing names filled. No marketing messages sent.`);
        if (result.uploaded_at) {
          const upload: GencouvImport = { id: result.batch_id, filename: result.filename || file.name,
            uploaded_at: result.uploaded_at, total: result.total, new_contacts: result.imported,
            existing_contacts: result.already_saved, available: true };
          setSavedUpload(upload); onUseUpload?.(upload);
        }
        setPreview(null);
        setFile(null);setConsentConfirmed(false);setConsentSource("");batchId.current=null;
        const input = document.getElementById("gencouv-upload") as HTMLInputElement | null;
        if (input) input.value = "";
        await load().catch(()=>setError("Contacts were saved. Refresh import history to reload the saved list."));
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to import file."); }
    finally { submissionLock.current=false;setBusy(false); }
  }

  return <div className="gencouv-marketing" style={{ display: "grid", gap: 18, maxWidth: 1050, margin: "0 auto" }}>
    <section className="admin-panel" id="gencouv-contact-import">
      <div className="admin-panel-header">
        <div>
          <h2>Upload email contacts</h2>
          <p>Choose a CSV, Excel or TXT file. Preview and save the contacts before selecting campaign recipients. Uploading does not send emails.</p>
        </div>
        <span className="admin-status">No automatic sending</span>
      </div>
      <div style={{ display: "grid", gap: 14 }}>
        <label style={{ display: "grid", gap: 7 }}>
          <strong>Contact document</strong>
          <input id="gencouv-upload" aria-label="Contact document" disabled={busy} type="file" accept=".csv,.xlsx,.xls,.txt" onChange={e => { setFile(e.target.files?.[0] || null);batchId.current=null;setConsentConfirmed(false);setConsentSource(""); setPreview(null); setMessage(""); }} />
          <small>CSV, Excel, or TXT, maximum 2 MB and 500 rows. Excel/CSV files need an Email column. Include Name, Full Name, or First Name / Last Name for personalization. TXT also supports Name &lt;email@example.com&gt;, one contact per line.</small>
        </label>
        <label style={{ display: "grid", gap: 7 }}>
          <strong>Optional category</strong>
          <select value={categoryId} onChange={e => { setCategoryId(e.target.value);batchId.current=null; setPreview(null); }}>
            <option value="">No category</option>
            {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <small>Categories are created by you. <Link href="/dashboard/gencouv/categories">Manage categories</Link></small>
        </label>
        <label style={{display:"flex",gap:8,alignItems:"start"}}><input type="checkbox" checked={consentConfirmed} onChange={e=>{setConsentConfirmed(e.target.checked);batchId.current=null;setPreview(null);}} /> I confirm all NEW contacts in this upload agreed to receive promotional emails from Gencouv. One answer applies to this entire import.</label>
        {consentConfirmed && <label className="admin-field">Where was consent obtained?<input required minLength={8} maxLength={300} value={consentSource} onChange={e=>{setConsentSource(e.target.value);setPreview(null);batchId.current=null;}} placeholder="e.g. event registration opt-in, website form" /><small>Describe the actual opt-in source in 8–300 characters.</small></label>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <button type="button" disabled={!file || busy} onClick={() => void submit(true)}>Preview contacts</button>
          <button type="button" disabled={!file || busy || !preview || (consentConfirmed && consentSource.trim().length < 8)} onClick={() => void submit(false)}>Save reviewed contacts</button>
        </div>
      </div>
      {busy&&<p role="status">Processing the reviewed contact document…</p>}
      {error && <p role="alert" style={{ color: "#fca5a5" }}>{error}</p>}
      {message && <p role="status">{message}</p>}
      {savedUpload && <div className="gencouv-upload-summary">
        <strong>Saved upload: {savedUpload.filename}</strong>
        <p>Uploaded <time dateTime={savedUpload.uploaded_at}>{new Date(savedUpload.uploaded_at).toLocaleString()}</time> · {savedUpload.total} contacts in this list.</p>
        {savedUpload.existing_contacts > 0 && <p>Existing contacts are included in this dated upload without creating duplicate CRM records. Their original dates and permission records are preserved.</p>}
        {onUseUpload && <button type="button" className="gencouv-primary" onClick={()=>{onUseUpload(savedUpload);document.getElementById("bulk-campaigns")?.scrollIntoView({block:"start",behavior:"smooth"});}}>Use these {savedUpload.total} contacts in campaign</button>}
      </div>}
      {preview && <div style={{ marginTop: 18, borderTop: "1px solid var(--admin-border)", paddingTop: 14 }}>
        <h3>Import preview</h3>
        <p>{preview.total} unique valid contacts, {preview.new_contacts} new, {preview.existing_contacts} already saved, {preview.duplicates_in_file} duplicates removed, {preview.invalid} invalid.</p>
        <p>{preview.named_contacts} contacts have names in this file; {preview.unnamed_contacts} have no name. Missing names use “there” in personalized greetings. Existing nonempty names and consent are preserved.</p>
        <ul>{preview.sample.map(row => <li key={row.email}>{row.full_name ? `${row.full_name} · ` : ""}{row.email}</li>)}</ul>
        <p>{consentConfirmed ? "New contacts will have consent recorded from the stated source. Existing contacts keep their prior consent status." : "Uploaded contacts will be saved with marketing consent unverified."} Saving does not send emails or enroll anyone in an automated campaign.</p>
      </div>}
    </section>
    <section className="admin-panel" aria-label="Dated contact uploads"><h2>Recent uploads</h2>
      {history.slice(0,compact?5:20).map(upload=><article className="gencouv-upload-history" key={upload.id}>
        <strong>{upload.filename}</strong><p><time dateTime={upload.uploaded_at}>{new Date(upload.uploaded_at).toLocaleString()}</time> · {upload.total} contacts · {upload.new_contacts} new · {upload.existing_contacts} already saved</p>
        {!upload.available && <p>This older upload needs its document re-uploaded to recover the exact list.</p>}
        {onUseUpload && <button type="button" disabled={!upload.available||busy} onClick={()=>{onUseUpload(upload);document.getElementById("bulk-campaigns")?.scrollIntoView({block:"start",behavior:"smooth"});}}>Use upload in campaign</button>}
      </article>)}
      {!loading&&!history.length&&<p>No recorded uploads yet. Preview and save a document to create a dated recipient list.</p>}
    </section>
    {compact ? <p><Link href="/dashboard/gencouv/contacts">View saved contacts and import history →</Link></p> : <>
    <section className="admin-panel">
      <div className="admin-panel-header"><div><h2>Saved Gencouv contacts</h2><p>Most recent 100 records, including existing CRM contacts. Imported addresses require consent verification before marketing.</p></div><span className="admin-status">{contacts.length} shown</span></div>
      <button type="button" disabled={busy||loading} onClick={()=>{setError("");void load().catch(()=>setError("Unable to refresh contacts. Please retry."));}}>Refresh contacts</button>
      {loading?<p role="status">Loading saved contacts and categories…</p>:null}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", minWidth: 600, borderCollapse: "collapse" }}>
          <thead><tr><th align="left">Contact</th><th align="left">Email</th><th align="left">Company</th><th align="left">Marketing consent</th><th align="left">First saved</th><th align="left">First uploaded</th></tr></thead>
          <tbody>{contacts.map(c => <tr key={c.id} style={{ borderTop: "1px solid var(--admin-border)" }}>
            <td style={{ padding: 12 }}>{c.full_name || "Unnamed"}</td>
            <td style={{ padding: 12 }}>{c.email}</td>
            <td style={{ padding: 12 }}>{c.company_name || "—"}</td>
            <td style={{ padding: 12 }}>{c.metadata?.marketing_consent || "Not verified"}</td>
            <td><time dateTime={c.created_at}>{new Date(c.created_at).toLocaleString()}</time></td>
            <td>{c.metadata?.imported_at?<time dateTime={c.metadata.imported_at}>{new Date(c.metadata.imported_at).toLocaleString()}</time>:"—"}</td>
          </tr>)}</tbody>
        </table>
        {!loading&&!error&&!contacts.length && <p>No saved contacts yet.</p>}
      </div>
    </section>
    </>}
  </div>;
}
