import Link from "next/link";
import { getFluxWalletSummary } from "@/lib/flux-credits";
function remainingDays(endsAt: string) { return Math.max(0, Math.ceil((Date.parse(endsAt) - Date.now()) / 86400000)); }
export default async function TrialStatusBanner({ organizationId }: { organizationId: string }) {
  const wallet = await getFluxWalletSummary(organizationId).catch(() => null);
  if (!wallet?.trialEndsAt) return null;
  return <section className="portal-getting-started" aria-label="Free trial status">
    <strong>Basic free trial · {remainingDays(wallet.trialEndsAt)} days remaining</strong>
    <p>{wallet.balance.toLocaleString()} Flux Credits remaining · Ends {new Intl.DateTimeFormat("en-NG", {dateStyle:"medium"}).format(new Date(wallet.trialEndsAt))}</p>
    <Link href="/portal/billing#plans">Compare plans and upgrade</Link>
  </section>;
}
