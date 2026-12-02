"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { safeAuthPath } from "@/lib/auth-navigation";
import { MailCheck } from "@/components/admin/ServerIcons";

const COOLDOWN_SECONDS = 60;

export default function VerifyEmailClient({ email, txRef = "", nextPath = "/portal", invitationToken = "" }: { email: string; txRef?: string; nextPath?: string; invitationToken?: string }) {
  const [seconds, setSeconds] = useState(COOLDOWN_SECONDS);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const safeNext = safeAuthPath(nextPath);
  const loginParams = new URLSearchParams({next: invitationToken ? safeNext : "/portal", email});
  if (txRef) loginParams.set("tx_ref", txRef);
  if (invitationToken) loginParams.set("invitation_token", invitationToken);
  const loginHref = `/account/login?${loginParams.toString()}`;
  const recoveryHref = `/account/forgot-password?next=${encodeURIComponent("/portal")}`;

  useEffect(() => {
    if (seconds <= 0) return;
    const timer = window.setInterval(() => setSeconds((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [seconds]);

  async function resend() {
    if (!email || seconds > 0 || sending) return;
    setSending(true); setMessage(""); setError("");
    try {
      const response = await fetch("/api/client-auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Unable to resend email.");
      setMessage(result.message || "If verification is still needed, a new link has been requested."); setSeconds(COOLDOWN_SECONDS);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to resend email.");
    } finally { setSending(false); }
  }

  return (
    <div className="admin-login-card">
      <div className="admin-login-icon"><MailCheck size={22} /></div>
      <div>
        <p className="admin-kicker">Email verification</p>
        <h1>Check your email</h1>
        <p className="admin-muted">If this address needs verification, look for a confirmation link at:</p>
        <strong>{email || "your email"}</strong>
      </div>
      <p className="admin-muted">Already registered or verified? You do not need another confirmation link. Sign in with your existing password or reset it below. If you are new, check your spam folder too.</p>
      {txRef ? <p className="admin-form-message">Your payment is secured. Verify your email, then sign in to continue to onboarding.</p> : null}
      {message ? <p role="status" className="admin-form-message">{message}</p> : null}
      {error ? <p role="alert" className="admin-error">{error}</p> : null}
      <button type="button" onClick={resend} disabled={seconds > 0 || sending || !email}>{sending ? "Sending..." : seconds > 0 ? `Resend in ${seconds}s` : "Resend email"}</button>
      <p className="admin-muted"><Link href={loginHref}>Sign in to your account</Link></p>
      <p className="admin-muted"><Link href={recoveryHref}>Forgot your password? Reset it</Link></p>
    </div>
  );
}
