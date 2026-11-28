"use client";
import { useRef, useState } from "react";
export default function MaiaOnboardingPreview({ saved }: { saved: boolean }) {
  const [question, setQuestion] = useState("What services do you offer?");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const running = useRef(false);
  const attempt = useRef<{ question: string; id: string } | null>(null);
  async function test() {
    if (running.current || !saved) return;
    running.current = true; setBusy(true); setError("");
    if (attempt.current?.question !== question) attempt.current = { question, id: crypto.randomUUID() };
    try {
      const response = await fetch("/api/portal/onboarding-preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: question, request_id: attempt.current.id }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Preview unavailable.");
      setReply(result.reply);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Check your connection and try again."); }
    finally { running.current = false; setBusy(false); }
  }
  return <div className="portal-card" style={{ margin: 0 }}>
    <h3>Try Maia privately</h3>
    <p>This uses your saved business details and Flux Credits. It cannot contact customers, make bookings or change records.</p>
    {!saved && <p>Save your Maia details before testing.</p>}
    <label>Question for Maia<textarea rows={2} value={question} maxLength={2000} onChange={event => setQuestion(event.target.value)} /></label>
    <button className="portal-button secondary" type="button" disabled={busy || !saved || question.trim().length < 2} onClick={test}>{busy ? "Maia is answering…" : "Test Maia"}</button>
    {error && <p role="alert">{error}</p>}
    {reply && <div role="region" aria-label="Maia private preview" style={{ maxHeight: 240, overflowY: "auto", whiteSpace: "pre-wrap", marginTop: 16 }}>{reply}</div>}
  </div>;
}
