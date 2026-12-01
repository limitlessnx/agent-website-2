"use client";

import FluxLogo from "@/components/FluxLogo";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Menu } from "@/components/admin/ServerIcons";
import { useMobileNavigation } from "@/components/admin/MobileNavigationContext";
import styles from "./MobileAdminHeader.module.css";

export default function MobileAdminHeader({ workspaceName, surface = "dashboard" }: { workspaceName?: string; surface?: "dashboard" | "portal" } = {}) {
  const { open, openMenu } = useMobileNavigation();
  const pathname = usePathname();
  const isGencouv = pathname.startsWith("/dashboard/gencouv");
  const isLimitless = pathname.startsWith("/dashboard/limitless");
  const label = workspaceName || (isGencouv
    ? "GENCOUV"
    : isLimitless
      ? "LIMITLESS REALTY"
      : "FLUXKNIGHT");
  const homeHref = surface === "portal" ? "/portal" : isGencouv
    ? "/dashboard/gencouv"
    : isLimitless
      ? "/dashboard/limitless/leads"
      : "/dashboard";
  const mark = workspaceName ? workspaceName[0].toUpperCase() : isGencouv ? "G" : isLimitless ? "L" : "F";

  return (
    <header className={styles.header} aria-label={`${label} mobile header`}>
      <div className={styles.brandGroup}>
        <button
          type="button"
          className={styles.menuButton}
          onClick={openMenu}
          aria-label="Open navigation menu"
          aria-expanded={open}
          aria-controls={surface === "portal" ? "portal-mobile-navigation" : "admin-mobile-navigation"}
        >
          <Menu size={22} aria-hidden="true" />
        </button>
        <Link
          href={homeHref}
          className={styles.logo}
          aria-label={`${label} home`}
        >
          {workspaceName || isGencouv || isLimitless ? (
            <>
              <span className={styles.logoMark}>{mark}</span>
              <span className={styles.label}>{label}</span>
            </>
          ) : (
            <FluxLogo compact />
          )}
        </Link>
      </div>
      <div className={styles.actions}>
        <Link
          href={surface === "portal" ? "/portal/notifications" : "/dashboard/notifications"}
          className={styles.iconButton}
          aria-label="Open notifications"
        >
          <Bell size={18} />
        </Link>
        <Link
          href={surface === "portal" ? "/portal/settings" : "/dashboard/settings"}
          className={styles.avatar}
          aria-label="Open account settings"
        >
          <span>{mark}</span>
        </Link>
      </div>
    </header>
  );
}
