"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./CampaignAiWriter.module.css";

type Props = { endpoint: string; context: Record<string, string>; values: Record<string, string>; labels?: Record<string, string>; disabled?: boolean; message?: string; onApply: (values: Record<string, string>) => void };

export default function CampaignAiWriter({ endpoint, context, values, labels = {}, disabled = false, message, onApply }: Props) {
  const [separateBrief, setSeparateBrief] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [suggestion, setSuggestion] = useState<{ source: string; variables: Record<string, string>; warning?: string } | null>(null);
  const inline = message !== undefined;
  const hasText = Object.values(values).some(value => value.trim());
  const brief = inline ? (hasText ? "" : message) : separateBrief;
  const fingerprint = JSON.stringify({ context, values, brief, message });
  const latest = useRef(fingerprint);
  useEffect(() => { latest.current = fingerprint; }, [fingerprint]);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const visible = suggestion?.source === fingerprint ? suggestion : null;

  async function write(mode: "generate" | "improve" | "map") {
    if (controller.current || disabled || (!brief.trim() && !hasText) || (mode === "map" && !brief.trim())) return;
    const abort = new AbortController(); controller.current = abort;
    const source = fingerprint;
    setBusy(true); setError(""); setNotice(""); setSuggestion(null);
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...context, mode: mode === "map" ? "improve" : mode, brief, variables: mode === "map" ? {} : values, manualMapping: mode === "map" }), signal: abort.signal });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Unable to prepare a suggestion. Continue editing manually.");
      if (latest.current !== source) { setNotice("Your text changed while AI was writing. Generate a fresh suggestion for your latest text."); return; }
      if (!payload.variables || typeof payload.variables !== "object") throw new Error("The suggestion is incomplete. Your text is unchanged.");
      if (inline) {
        onApply(payload.variables);
        setNotice(payload.warning || "Message fitted to the template. Review the preview before sending.");
      } else {
        setSuggestion({ source, variables: payload.variables, warning: typeof payload.warning === "string" ? payload.warning : undefined });
      }
    } catch (reason) { if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : "AI writing is unavailable. Your text is unchanged."); }
    finally { if (!abort.signal.aborted) setBusy(false); controller.current = null; }
  }

  return <section className={styles.writer} aria-label="AI writing assistant">
    {inline ? (
      <div className={styles.actions}>
        <button type="button" disabled={disabled || busy || (!brief.trim() && !hasText)} onClick={() => void write("improve")} aria-busy={busy}>
          {busy ? "Formatting message…" : "Fit to WhatsApp template"}
        </button>
      </div>
    ) : <>
      <div className={styles.heading}><strong>Write with AI</strong><span>Draft suggestions · review before applying</span></div>
      <label className={styles.field}>What would you like to say?<textarea value={brief} onChange={event => { setSeparateBrief(event.target.value); setNotice(""); }} rows={3} maxLength={4000} disabled={disabled || busy} placeholder="Type or paste a complete manual message, or describe what you want AI to write. Include only confirmed details." /></label>
      <div className={styles.actions}>{context.campaignType !== "direct_message" && <button type="button" disabled={disabled || busy || !brief.trim()} onClick={() => void write("map")}>Map manual message to template</button>}<button type="button" disabled={disabled || busy || (!brief.trim() && !hasText)} onClick={() => void write("generate")} aria-busy={busy}>{busy ? "Preparing suggestion…" : "Generate with AI"}</button><button type="button" disabled={disabled || busy || !hasText} onClick={() => void write("improve")}>Improve with AI</button></div>
    </>}
    <p className={styles.hint}>{inline ? "AI formats your message into the approved template. AI credits apply." : "Manual mapping preserves your wording and extracts the selected template fields. Complex mapping and AI writing use credits. Review the result before applying."}</p>
    {visible && <div className={styles.suggestion}><strong>Suggested write-up</strong>
      {visible.warning && <p role="status" className={styles.hint}>{visible.warning}</p>}
      {Object.entries(visible.variables).map(([key, value]) => <div key={key}><span>{labels[key] || key.replaceAll("_", " ")}</span><p>{value}</p></div>)}
      <div className={styles.actions}><button type="button" disabled={disabled} onClick={() => { onApply(visible.variables); setSuggestion(null); setNotice(visible.warning || "Suggestion applied. Review the message preview before sending."); }}>Apply suggestion</button><button type="button" onClick={() => setSuggestion(null)}>Discard suggestion</button></div>
      <p className={styles.hint}>Your original text stays in the editor until you apply this suggestion. Nothing has been sent.</p>
    </div>}
    {busy && <p role="status" className={styles.hint}>Preparing a draft. Your current message is unchanged.</p>}
    {notice && <p role="status" className={styles.hint}>{notice}</p>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </section>;
}
