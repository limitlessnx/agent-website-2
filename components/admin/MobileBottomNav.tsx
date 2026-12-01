"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Bot,
  Home,
  Menu,
  MessageSquareText,
} from "@/components/admin/ServerIcons";
import { useMobileNavigation } from "@/components/admin/MobileNavigationContext";
import styles from "./MobileBottomNav.module.css";

const items = [
  { href: "/dashboard", label: "Home", icon: Home, exact: true },
  { href: "/dashboard/agents", label: "Agents", icon: Bot },
  { href: "/dashboard/conversations", label: "Inbox", icon: MessageSquareText },
  { href: "/dashboard/activity", label: "Activity", icon: Activity },
];

export default function MobileBottomNav({ surface = "dashboard" }: { surface?: "dashboard" | "portal" } = {}) {
  const pathname = usePathname();
  const { open, openMenu } = useMobileNavigation();
  const gencouv = pathname.startsWith("/dashboard/gencouv");
  const navigationItems = surface === "portal" ? [
    { href: "/portal", label: "Home", icon: Home, exact: true },
    { href: "/portal/agents", label: "Agents", icon: Bot },
    { href: "/portal/conversations", label: "Inbox", icon: MessageSquareText },
    { href: "/portal/real-estate/daily-briefs", label: "Activity", icon: Activity },
  ] : gencouv
    ? [
        { href: "/dashboard/gencouv", label: "Home", icon: Home, exact: true },
        { href: "/dashboard/gencouv#lead-contacts", label: "Leads", icon: Bot },
        {
          href: "/dashboard/gencouv#email-inbox",
          label: "Inbox",
          icon: MessageSquareText,
        },
        {
          href: "/dashboard/gencouv#website-funnel",
          label: "Analytics",
          icon: Activity,
        },
      ]
    : items;

  return (
    <nav className={styles.nav} aria-label="Mobile primary navigation">
      {navigationItems.map((item) => {
        const route = item.href.split("#")[0];
        const active = item.exact
          ? pathname === route
          : !item.href.includes("#") &&
            (pathname === route || pathname.startsWith(`${route}/`));
        return (
          <Link
            key={item.label}
            href={item.href}
            className={active ? styles.active : ""}
            aria-label={
              item.href === "/dashboard/conversations"
                ? "Conversations"
                : item.label
            }
            aria-current={active ? "page" : undefined}
          >
            <item.icon size={18} aria-hidden="true" />
            <span>{item.label}</span>
          </Link>
        );
      })}
      <button
        type="button"
        onClick={openMenu}
        className={open ? styles.active : ""}
        aria-label="Open full navigation menu"
        aria-expanded={open}
        aria-controls={surface === "portal" ? "portal-mobile-navigation" : "admin-mobile-navigation"}
      >
        <Menu size={18} aria-hidden="true" />
        <span>Menu</span>
      </button>
    </nav>
  );
}
