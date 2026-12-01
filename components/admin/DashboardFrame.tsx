import design from "./DashboardDesignSystem.module.css";
import enterprise from "./EnterprisePlatform.module.css";
import desktop from "./SuperAdminDesktop.module.css";
import mobile from "./MobileAdminPolish.module.css";
import reference from "./DashboardReferenceFidelity.module.css";

/** One visual foundation for the reference workspace and real estate tenants. */
export default function DashboardFrame({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div id="dashboard-theme-root" data-flux-ui data-dashboard-theme="dark" className={`${design.designSystem} ${enterprise.platform} ${desktop.desktopChrome} ${mobile.mobilePolish} ${reference.referenceFidelity} ${className}`}>{children}</div>;
}
