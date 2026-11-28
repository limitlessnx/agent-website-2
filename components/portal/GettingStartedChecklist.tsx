"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export default function GettingStartedChecklist({ sections }: { sections: Array<{ label: string; saved: boolean }> }) {
  const pathname = usePathname();
  if (pathname !== "/portal") return null;
  const saved = sections.filter(section => section.saved).length;
  return <details className="portal-getting-started">
    <summary>Getting started <span>{saved} of {sections.length} sections with saved details</span></summary>
    <p>Explore your dashboard now and return to setup whenever you are ready.</p>
    <div>{sections.map(section => <Link key={section.label} href="/portal/setup">
      <span>{section.label}</span><small>{section.saved ? "Edit saved details" : "Set up"}</small>
    </Link>)}</div>
  </details>;
}
