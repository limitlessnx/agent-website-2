"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, CheckCircle2 } from "@/components/admin/ServerIcons";
import { organizationIndustries } from "@/lib/organization-industries";
import styles from "./SetupForm.module.css";

type ReadyWorkspace = { redirect_to: string; trial?: { trial_ends_at?: string; credit_limit?: number } };

export default function SetupForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [industry, setIndustry] = useState("");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [ready, setReady] = useState<ReadyWorkspace | null>(null);
  const selected = organizationIndustries.find(item => item.slug === industry);
  const filtered = organizationIndustries.filter(item => item.label.toLowerCase().includes(query.toLowerCase()));

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    if (!industry) { setError("Choose your business industry."); setExpanded(true); return; }
    setLoading(true);
    setError("");
    try {
      const data = new FormData(event.currentTarget);
      const response = await fetch("/api/client-auth/setup-workspace", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ company_name: data.get("company_name"), industry_slug: industry }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Unable to create your workspace.");
      setReady({ redirect_to: result.redirect_to || "/portal", trial: result.trial });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Check your connection and try again.");
    } finally { setLoading(false); }
  }

  if (ready) return <section className={`admin-login-card ${styles.ready}`}>
    <CheckCircle2 size={36} aria-hidden="true" />
    <h1>Your workspace is ready</h1>
    {ready.trial?.trial_ends_at ? <p>Your 14-day Basic trial includes {ready.trial.credit_limit} Flux Credits.
      No payment card is required. Connect and approve customer channels when you are ready.</p> :
      <p>Explore your dashboard and complete your business setup at your own pace.</p>}
    <button type="button" onClick={() => { router.push(ready.redirect_to); router.refresh(); }}>Open my dashboard</button>
  </section>;

  return <form onSubmit={submit} className={`admin-login-card ${styles.form}`}>
    <div className="admin-login-icon"><Building2 size={22} /></div>
    <div><h1>Create your workspace</h1><p className="admin-muted">Tell us your business name and industry. You can add the details from your dashboard.</p></div>
    <label>Organization name
      <input name="company_name" required minLength={2} maxLength={120} autoComplete="organization"
        placeholder="Your business name" disabled={loading} />
    </label>
    <div className={styles.industry}>
      <label htmlFor="workspace-industry">Business industry</label>
      <input id="workspace-industry" role="combobox" aria-controls="industry-options" aria-expanded={expanded}
        aria-autocomplete="list" autoComplete="off" placeholder="Search industries" disabled={loading}
        value={expanded ? query : selected?.label || query}
        onFocus={() => { setExpanded(true); setQuery(""); }}
        onChange={event => { setQuery(event.target.value); setExpanded(true); setIndustry(""); }}
        onKeyDown={event => {
          if (event.key === "Escape") { setExpanded(false); return; }
          if (event.key === "ArrowDown") {
            event.preventDefault();
            document.querySelector<HTMLButtonElement>("#industry-options button")?.focus();
          }
        }} />
      {expanded && <div id="industry-options" role="listbox" aria-label="Business industries" className={styles.options}>
        {filtered.map(item => <button key={item.slug} type="button" role="option"
          aria-selected={industry === item.slug} onKeyDown={event => {
            const buttons = Array.from(event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>("button"));
            const index = buttons.indexOf(event.currentTarget);
            const next = event.key === "ArrowDown" ? (index + 1) % buttons.length : event.key === "ArrowUp" ? (index - 1 + buttons.length) % buttons.length : event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : -1;
            if (next >= 0) { event.preventDefault(); buttons[next].focus(); }
            if (event.key === "Escape") { setExpanded(false); document.getElementById("workspace-industry")?.focus(); }
          }} onClick={() => { setIndustry(item.slug); setExpanded(false); setQuery(""); }}>
          <Building2 size={18} aria-hidden="true" />{item.label}
        </button>)}
        {!filtered.length && <p>No matching industry. Choose “General or other business” if you need a flexible workspace.</p>}
      </div>}
    </div>
    {error && <p className="admin-error" role="alert">{error}</p>}
    <button type="submit" disabled={loading}>{loading ? "Creating workspace…" : "Create workspace"}</button>
  </form>;
}
