"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
export default function OnboardingMilestone({ completed }: { completed: boolean }) {
  const pathname = usePathname();
  useEffect(() => {
    const stage = pathname === "/portal" ? "dashboard_accessed" : pathname === "/portal/setup" ? "business_setup_started" : null;
    if (completed) void fetch("/api/client-onboarding/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stage: "business_setup_completed" }) }).catch(() => undefined);
    if (stage) void fetch("/api/client-onboarding/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stage }) }).catch(() => undefined);
  }, [pathname, completed]);
  return null;
}
