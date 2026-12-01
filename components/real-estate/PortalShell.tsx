import Link from "next/link";
import DashboardFrame from "@/components/admin/DashboardFrame";
import MobileAdminHeader from "@/components/admin/MobileAdminHeader";
import MobileBottomNav from "@/components/admin/MobileBottomNav";
import WorkspaceRail from "@/components/admin/WorkspaceRail";
import { MobileNavigationProvider } from "@/components/admin/MobileNavigationContext";
import PortalSidebar, { type PortalNavCapabilities } from "@/app/portal/PortalSidebar";
import ClientLogoutButton from "@/app/portal/ClientLogoutButton";
import type { IndustryExperience } from "@/lib/industryExperience";
import styles from "./PortalShell.module.css";

export default function RealEstatePortalShell({ children, setup, organization, organizationId, role, unreadNotifications, capabilities, experience, preview, switcher, assistant }: {
  children: React.ReactNode; setup: React.ReactNode; organization: string; organizationId: string; role: string; unreadNotifications: number;
  capabilities: PortalNavCapabilities; experience: IndustryExperience; preview: boolean; switcher?: React.ReactNode; assistant?: React.ReactNode;
}) {
  return <DashboardFrame className={styles.shell}>
    <MobileNavigationProvider>
      <MobileAdminHeader workspaceName={organization} surface="portal" />
      <div className="admin-shell fluxknight-platform-shell">
        <PortalSidebar referenceNavigation organization={organization} role={role} unreadNotifications={unreadNotifications} capabilities={capabilities} experience={experience} />
        <section className="admin-main">
          <header className="admin-topbar">
            <div className="admin-breadcrumb"><strong>{organization}</strong><span>Real Estate</span></div>
            <Link className={styles.search} href="/portal/customers">Search leads and contacts</Link>
            <div className="admin-topbar-actions"><Link className="admin-period" href="/portal/notifications">Notifications {unreadNotifications || ""}</Link><Link className="admin-period" href="/portal/settings">Settings</Link>{switcher}{preview ? <Link href="/dashboard/preview/exit">Exit tenant preview</Link> : <ClientLogoutButton/>}</div>
          </header>
          <WorkspaceRail activeOrganization={{kind:"tenant",id:organizationId,name:organization}} surface="portal"/>
          {children}
          <div className={styles.setup}>{setup}</div>
        </section>
        {assistant}
        <MobileBottomNav surface="portal" />
      </div>
    </MobileNavigationProvider>
  </DashboardFrame>;
}
