"use client";

import { usePathname } from "next/navigation";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import LeoSupportDock from "@/components/LeoSupportDock";
import CampaignKeyboardViewport from "@/components/CampaignKeyboardViewport";

export default function SiteShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isApplicationArea =
    pathname === "/login" ||
    pathname === "/manage-organizations" ||
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/portal") ||
    pathname.startsWith("/onboarding") ||
    pathname.startsWith("/account");

  if (isApplicationArea) return <main>{pathname.startsWith("/dashboard") || pathname.startsWith("/portal") ? <CampaignKeyboardViewport key={pathname} /> : null}{children}</main>;

  return (
    <>
      <Navbar />
      <main>{children}</main>
      <Footer />
      <LeoSupportDock />
    </>
  );
}
