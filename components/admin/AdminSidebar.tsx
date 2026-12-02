"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import {
  Activity, ArrowLeft, ArrowRight, Bot, BrainCircuit, Building2, ChevronDown, ClipboardList,
  CreditCard, Database, ExternalLink, Gauge, Globe2, Home, LifeBuoy, LineChart, Megaphone,
  MessageSquareText, Plus, Search, Settings, ShieldCheck, Target, Users, X,
} from "@/components/admin/ServerIcons";
import ClientLogoutButton from "@/app/portal/ClientLogoutButton";
import { realEstateTenantNavigation, type RealEstateNavigationCapabilities } from "@/lib/real-estate-navigation";
import LogoutButton from "@/components/admin/LogoutButton";
import FluxknightLogo from "@/components/admin/FluxknightLogo";
import FluxknightMark from "@/components/admin/FluxknightMark";
import { useMobileNavigation } from "@/components/admin/MobileNavigationContext";
import {
  getAdminNavGroupsForWorkspace,
  PUBLIC_SITE_NAV,
  getActiveAdminNavGroup,
  isAdminNavItemActive,
  type AdminNavGroup,
  type AdminNavSection,
  type AdminNavItem,
} from "@/components/admin/navigationConfig";
import styles from "@/components/admin/AdminSidebar.module.css";
import extras from "@/components/admin/AdminSidebarExtras.module.css";
import { useDialogFocusTrap } from "@/components/admin/useDialogFocusTrap";

type NavItem = AdminNavItem & { icon: ComponentType<{ size?: number }> };
type NavSection = Omit<AdminNavSection, "items"> & { items: NavItem[] };
type NavGroup = Omit<AdminNavGroup, "sections"> & { sections: NavSection[] };
export type TenantNavItem = { id: string; organizationId: string; name: string; status: string };

const ICON_BY_HREF: Record<string, ComponentType<{ size?: number }>> = {
  "/portal": Home, "/portal/notifications": Activity, "/portal/customers": Building2,
  "/portal/conversations": MessageSquareText, "/portal/workflows": Activity,
  "/portal/agents": Bot, "/portal/integrations": Globe2, "/portal/integrations#social": Megaphone,
  "/portal/campaigns": Megaphone, "/portal/analytics": LineChart, "/portal/billing": CreditCard,
  "/portal/settings": Settings, "/portal/team": Users, "/portal/support": LifeBuoy,
  "/portal/real-estate/maia": BrainCircuit, "/portal/real-estate/leo": Bot,
  "/portal/real-estate/payments": CreditCard, "/portal/real-estate/followups": Activity,
  "/portal/real-estate/daily-briefs": Activity,
  "/dashboard": Home,
  "/dashboard/control-center": Gauge,
  "/dashboard/lifecycle": Activity,
  "/dashboard/support": LifeBuoy,
  "/dashboard/health": ShieldCheck,
  "/dashboard/value": LineChart,
  "/dashboard/expansion": Target,
  "/dashboard/retention": ShieldCheck,
  "/dashboard/evaluations": ClipboardList,
  "/dashboard/agents": Bot,
  "/dashboard/email": MessageSquareText,
  "/dashboard/conversations": MessageSquareText,
  "/dashboard/social": Megaphone,
  "/dashboard/flux-studio": Megaphone,
  "/dashboard/activity": Activity,
  "/dashboard/analytics": LineChart,
  "/dashboard/limitless/leads": Building2,
  "/dashboard/gencouv": LineChart,
  "/dashboard/workflows": Activity,
  "/dashboard/billing": CreditCard,
  "/dashboard/ai-models": BrainCircuit,
  "/dashboard/knowledge": Database,
  "/dashboard/memory": BrainCircuit,
  "/dashboard/settings": Settings,
  "/dashboard/onboarding#new-client": Plus,
  "/dashboard/clients": Users,
};

function sectionWithIcons(section: AdminNavSection): NavSection {
  return {
    ...section,
    items: section.items.map((item) => ({
      ...item,
      icon: ICON_BY_HREF[item.href] || Building2,
    })),
  };
}

function withIcons(group: AdminNavGroup): NavGroup {
  return {
    ...group,
    sections: group.sections.map((section) => sectionWithIcons(section)),
  };
}

function groupItems(group: NavGroup) {
  return group.sections.flatMap((section) => section.items);
}

function sectionId(groupId: string, section: AdminNavSection, sectionIndex: number) {
  return section.label
    ? `${groupId}:${section.label.toLowerCase().replaceAll(" ", "-")}`
    : `${groupId}:${sectionIndex}`;
}

type ActiveOrganization = { kind: "system" | "tenant"; id: string; name: string };

export default function AdminSidebar({ email, tenants, activeOrganization, tenantWorkspace }: { email: string; tenants: TenantNavItem[]; activeOrganization: ActiveOrganization; tenantWorkspace?: { role: string; capabilities: RealEstateNavigationCapabilities; switcher?: React.ReactNode; preview?: boolean } }) {
  const pathname = usePathname();
  const platformGroups = useMemo<NavGroup[]>(() => (tenantWorkspace ? realEstateTenantNavigation(tenantWorkspace.capabilities) : getAdminNavGroupsForWorkspace({kind:activeOrganization.kind,id:activeOrganization.id})).map((group) => withIcons(group)), [activeOrganization.kind,activeOrganization.id,tenantWorkspace]);
  const activeGroupId = getActiveAdminNavGroup(pathname,platformGroups);
  const [openGroups, setOpenGroups] = useState<string[]>(() => (activeGroupId ? [activeGroupId] : ["overview"]));
  const [openSections, setOpenSections] = useState<string[]>([]);
  const [publicSiteOpen, setPublicSiteOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const { open: mobileOpen, closeMenu } = useMobileNavigation();
  const sidebarRef = useRef<HTMLElement>(null);
  useDialogFocusTrap(mobileOpen, sidebarRef, closeMenu);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 900px)");
    const syncInert = () => {
      if (!sidebarRef.current) return;
      if (media.matches && !mobileOpen) sidebarRef.current.setAttribute("inert", "");
      else sidebarRef.current.removeAttribute("inert");
    };
    syncInert();
    media.addEventListener("change", syncInert);
    return () => media.removeEventListener("change", syncInert);
  }, [mobileOpen]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("fluxknight-dashboard-sidebar");
      const next = saved === "collapsed";
      requestAnimationFrame(() => setCollapsed(next));
      const root = document.getElementById("dashboard-theme-root");
      if (root) root.dataset.sidebarCollapsed = String(next);
    } catch {}
  }, []);

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem("fluxknight-dashboard-sidebar", next ? "collapsed" : "expanded");
        const root = document.getElementById("dashboard-theme-root");
        if (root) root.dataset.sidebarCollapsed = String(next);
      } catch {}
      return next;
    });
  }

  function toggleGroup(id: string) {
    setOpenGroups((current) => current.includes(id) ? current.filter((groupId) => groupId !== id) : [...current, id]);
  }

  function toggleSection(id: string) {
    setOpenSections((current) => current.includes(id) ? current.filter((section) => section !== id) : [...current, id]);
  }

  const workspaceName = activeOrganization.name;

  const systemOrganizations = [
    { id: "fluxknight", href: "/dashboard/platform", label: "Fluxknight", meta: "Platform administration" },
    { id: "limitless-realty", href: "/dashboard/limitless/leads", label: "Limitless Realty", meta: "Internal organization" },
    { id: "gencouv", href: "/dashboard/gencouv", label: "Gencouv", meta: "Internal organization" },
  ];

  async function switchOrganization(kind: "system" | "tenant", id: string, href: string) {
    if (switching || tenantWorkspace) return;
    setSwitching(true);
    setSwitchError("");
    try {
      const response = await fetch("/api/admin/organization-context", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, id }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error || "Workspace could not be switched. Try again.");
      }
      setWorkspaceOpen(false);
      closeMenu();
      window.location.assign(href);
    } catch (error) { setSwitchError(error instanceof Error ? error.message : "Connection unavailable. Try again."); }
    finally { setSwitching(false); }
  }

  return <>
    <button className={`${styles.backdrop} ${mobileOpen ? styles.backdropOpen : ""}`} type="button" aria-label="Close navigation menu" aria-hidden={!mobileOpen} tabIndex={mobileOpen ? 0 : -1} onClick={closeMenu} />
    <aside ref={sidebarRef} id={tenantWorkspace ? "portal-mobile-navigation" : "admin-mobile-navigation"} className={`admin-sidebar ${styles.sidebar} ${mobileOpen ? styles.sidebarOpen : ""}`} aria-label={tenantWorkspace ? "Workspace navigation" : "Admin navigation"} aria-modal={mobileOpen ? true : undefined} role={mobileOpen ? "dialog" : undefined} tabIndex={mobileOpen ? -1 : undefined}>
      <div className={styles.mobileHeader}>
        <span id="admin-navigation-title" className={styles.mobileMenuTitle}>Navigation</span>
        <button type="button" onClick={closeMenu} aria-label="Close navigation menu"><X size={20} /></button>
      </div>

      <div className={styles.brandRow}>
        <Link href={tenantWorkspace ? "/portal" : "/dashboard"} onClick={closeMenu} className={`admin-brand ${styles.brand} ${extras.brandLockup}`}>
          <FluxknightLogo className={extras.wordmark} />
          <FluxknightMark className={styles.compactLogo} />
          <small>Serve Better. Operate Smarter.</small>
        </Link>
        <button
          type="button"
          className={styles.collapseToggle}
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expand dashboard navigation" : "Collapse dashboard navigation"}
          title={collapsed ? "Expand navigation" : "Collapse navigation"}
        >
          {collapsed ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}
        </button>
      </div>

      <div className={extras.workspaceWrap}>
        <button type="button" className={extras.workspaceSwitcher} title={workspaceName} onClick={() => setWorkspaceOpen((current) => !current)} aria-expanded={workspaceOpen}>
          <span className={extras.workspaceIcon}><Building2 size={16} /></span>
          <span><small>Current workspace</small><strong>{workspaceName}</strong></span>
          <ChevronDown size={15} className={workspaceOpen ? extras.workspaceChevronOpen : extras.workspaceChevron} />
        </button>
        {workspaceOpen && tenantWorkspace ? <div className={extras.workspaceMenu}><div className={extras.workspaceSectionLabel}>Your workspace</div><strong>{workspaceName}</strong>{tenantWorkspace.switcher}<Link href="/portal/settings" onClick={closeMenu}>Workspace settings</Link>{tenantWorkspace.preview ? <Link href="/dashboard/preview/exit">Exit tenant preview</Link> : null}</div> : workspaceOpen ? <div className={extras.workspaceMenu}>
          {switchError ? <p role="alert" className={extras.workspaceEmpty}>{switchError}</p> : null}
          {switching ? <p role="status" className={extras.workspaceEmpty}>Verifying workspace…</p> : null}
          <div className={extras.workspaceSectionLabel}>System Organizations</div>
          {systemOrganizations.map((workspace) => <button key={workspace.id} type="button" disabled={switching} onClick={() => void switchOrganization("system", workspace.id, workspace.href)} data-active={activeOrganization.kind === "system" && activeOrganization.id === workspace.id}>
            <span><strong>{workspace.label}</strong><small>{workspace.meta}</small></span>
          </button>)}
          <div className={extras.workspaceSectionLabel}>Tenant Organizations</div>
          {tenants.length ? tenants.slice(0, 6).map((tenant) => {
            const href = `/dashboard/preview/tenant/${encodeURIComponent(tenant.organizationId)}`;
            return <button key={tenant.organizationId} type="button" disabled={switching} onClick={() => void switchOrganization("tenant", tenant.organizationId, href)} data-active={activeOrganization.kind === "tenant" && activeOrganization.id === tenant.organizationId}>
              <span><strong>{tenant.name}</strong><small>{tenant.status.replaceAll("_", " ")}</small></span>
            </button>;
          }) : <span className={extras.workspaceEmpty}>No tenant organizations yet</span>}
          <Link href="/dashboard/clients" onClick={() => { setWorkspaceOpen(false); closeMenu(); }} className={extras.manageWorkspaces}>
            <Search size={14} /><span>Browse tenant organizations</span>
          </Link>
        </div> : null}
      </div>

      <nav className={`admin-nav ${styles.nav}`} aria-label="Dashboard navigation">
        {platformGroups.map((group) => {
          const hasActiveItem = groupItems(group).some((item) => isAdminNavItemActive(pathname, item.href, item.exact));
          const isOpen = openGroups.includes(group.id) || group.id === activeGroupId;
          return <section key={group.id} data-nav-group={group.id} className={`${styles.group} ${hasActiveItem ? styles.groupActive : ""}`}>
            <button type="button" className={styles.trigger} onClick={() => toggleGroup(group.id)} aria-expanded={isOpen}>
              <span className={styles.triggerLabel}>{group.label}</span>
              <ChevronDown size={15} className={`${styles.chevron} ${isOpen ? styles.chevronOpen : ""}`} />
            </button>
            <div className={`${styles.items} ${isOpen ? styles.itemsOpen : ""}`}>
              {group.sections.map((section, sectionIndex) => {
                const nestedSectionId = sectionId(group.id, section, sectionIndex);
                const hasActiveSectionItem = section.items.some((item) => isAdminNavItemActive(pathname, item.href, item.exact));
                const isSectionOpen = openSections.includes(nestedSectionId);
                return <div key={nestedSectionId} className={styles.section}>
                  {section.label ? <button type="button" className={`${styles.sectionTrigger} ${hasActiveSectionItem ? styles.sectionTriggerActive : ""}`} onClick={() => toggleSection(nestedSectionId)} aria-expanded={isSectionOpen}><span className={styles.sectionLabelText}>{section.label}</span><ChevronDown size={14} className={`${styles.chevron} ${isSectionOpen ? styles.chevronOpen : ""}`} /></button> : null}
                  <div className={`${section.label ? styles.sectionItems : ""} ${!section.label || isSectionOpen ? styles.sectionItemsOpen : ""}`}>
                    {section.items.map((item) => {
                      const active = isAdminNavItemActive(pathname, item.href, item.exact);
                      return <Link key={item.href} href={item.href} onClick={closeMenu} aria-current={active ? "page" : undefined}>
                        <item.icon size={17} /><span>{item.label}</span>{item.meta ? <small>{item.meta}</small> : null}
                      </Link>;
                    })}
                  </div>
                </div>;
              })}
            </div>
          </section>;
        })}

        <section className={styles.group}>
          <button type="button" className={styles.trigger} onClick={() => setPublicSiteOpen((current) => !current)} aria-expanded={publicSiteOpen}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Globe2 size={15} /> Public Website</span>
            <ChevronDown size={15} className={`${styles.chevron} ${publicSiteOpen ? styles.chevronOpen : ""}`} />
          </button>
          <div className={`${styles.items} ${publicSiteOpen ? styles.itemsOpen : ""}`}>
            <div className={styles.section}><div className={styles.sectionItemsOpen}>
              {PUBLIC_SITE_NAV.map((item) => <a key={item.href} href={item.href} target="_blank" rel="noreferrer" onClick={closeMenu}><ExternalLink size={16} /><span>{item.label}</span></a>)}
            </div></div>
          </div>
        </section>
      </nav>

      <div className={`admin-sidebar-footer ${styles.footer}`}>
        <div className={extras.userCard}><span><Database size={15} /></span><div><strong>{tenantWorkspace ? tenantWorkspace.role : "Platform Admin"}</strong><small>{email}</small></div></div>
        {tenantWorkspace ? (tenantWorkspace.preview ? <Link href="/dashboard/preview/exit">Exit tenant preview</Link> : <ClientLogoutButton/>) : <LogoutButton />}
      </div>
    </aside>
  </>;
}
