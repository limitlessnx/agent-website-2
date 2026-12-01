import RealEstatePortalShell from "@/components/real-estate/PortalShell";
import TrialStatusBanner from "@/components/portal/TrialStatusBanner";
import OnboardingMilestone from "@/components/portal/OnboardingMilestone";
import GettingStartedChecklist from "@/components/portal/GettingStartedChecklist";
import { getOnboardingSections } from "@/lib/onboarding-progress";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getClientSession, getActiveManagerOrganizations } from "@/lib/client-auth";
import { getClientOnboardingProfile, ensureClientOnboardingProfile, getClientWorkspaceIndustry } from "@/lib/client-workspace-onboarding";
import { getOrganizationUnreadNotificationCount, syncLifecycleDashboardNotifications } from "@/lib/dashboard-notifications";
import { getPortalCapabilities } from "@/lib/portal-access";
import { getIndustryExperience } from "@/lib/industryExperience";
import { LeoConversationProvider } from "@/components/leo/LeoConversationContext";
import TenantLeoFloatingButton from "@/components/portal/TenantLeoFloatingButton";
import PortalSidebar from "./PortalSidebar";
import ManagerWorkspaceSwitcher from "./ManagerWorkspaceSwitcher";
import ClientLogoutButton from "./ClientLogoutButton";
import FluxLogo from "@/components/FluxLogo";
import { Bell, LifeBuoy } from "lucide-react";
import hotelStyles from "@/components/portal/hotel/HotelMobileShell.module.css";
import "./portal.css";
import "./marketplace.css";
import "@/components/ui/dashboard-foundation.css";

export const dynamic = "force-dynamic";

export default async function PortalLayout({children}:{children:React.ReactNode}) {
  const session=await getClientSession();
  if(!session)redirect("/account/login");

  const [profile,capabilities,managerOrganizations]=await Promise.all([
    getClientOnboardingProfile(session.organizationId).then(profile => {
      if (profile || session.role !== "owner" || session.isAdminPreview) return profile;
      return ensureClientOnboardingProfile({organizationId:session.organizationId,membershipId:session.membershipId,userId:session.userId,businessName:session.organizationSlug,email:session.email});
    }).catch(()=>null),
    getPortalCapabilities(session),
    session.role === "manager" ? getActiveManagerOrganizations(session.userId).catch(()=>[]) : Promise.resolve([]),
  ]);
  // A missing profile must not cause a portal/onboarding redirect loop.
  if(!profile) return <main className="portal-page"><section className="portal-card" role="alert"><h1>Workspace information unavailable</h1><p>Your account is signed in. Retry loading your workspace without creating another organization.</p><Link className="portal-button" href="/portal">Retry dashboard</Link><ClientLogoutButton/></section></main>;
  const experience=getIndustryExperience(await getClientWorkspaceIndustry(session.organizationId,profile));

  await syncLifecycleDashboardNotifications(session.organizationId).catch(()=>undefined);
  const unreadNotifications=await getOrganizationUnreadNotificationCount(session.organizationId,session.userId).catch(()=>0);

  const leoScope = `${session.organizationId}:${session.userId}`;
  if (experience.slug === "real-estate") return <LeoConversationProvider key={leoScope} tenantScope={leoScope}>
    <RealEstatePortalShell email={session.email} organization={profile.business_name||session.organizationSlug} organizationId={session.organizationId} role={capabilities.role} unreadNotifications={unreadNotifications} capabilities={capabilities} experience={experience} preview={Boolean(session.isAdminPreview)} assistant={session.isAdminPreview ? null : <TenantLeoFloatingButton referenceStyle/>}
      switcher={session.role === "manager" ? <ManagerWorkspaceSwitcher organizations={managerOrganizations} currentOrganizationId={session.organizationId}/> : null}
      setup={<>{session.role === "owner" && !session.isAdminPreview ? <><TrialStatusBanner organizationId={session.organizationId}/>{profile.status === "in_progress" ? <GettingStartedChecklist sections={getOnboardingSections(profile)}/> : null}<OnboardingMilestone completed={Boolean(profile.completed_at)}/></> : null}</>}>
      {children}
    </RealEstatePortalShell>
  </LeoConversationProvider>;
  return <LeoConversationProvider key={leoScope} tenantScope={leoScope}>
    <div data-flux-ui className={`portal-shell ${experience.slug==="hotels"?hotelStyles.shell:""}`}>
      <PortalSidebar
        organization={profile.business_name||session.organizationSlug}
        role={capabilities.role}
        unreadNotifications={unreadNotifications}
        capabilities={{
          customers:capabilities.customers,
          conversations:capabilities.conversations,
          systems:capabilities.systems,
          appointments:capabilities.appointments,
          analytics:capabilities.analytics,
          billing:capabilities.billing,
          team:capabilities.team,
          support:capabilities.support,
        }}
        experience={experience}
      />
      <section className="portal-main">
        <header className="portal-topbar">{experience.slug==="hotels"?<Link href="/portal" className={hotelStyles.mobileBrand} aria-label="Fluxknight hotel home"><FluxLogo/><small>Hotel &amp; Hospitality</small></Link>:null}<div className={experience.slug==="hotels"?hotelStyles.desktopIdentity:undefined}><span>{experience.name} workspace</span><strong>{profile.business_name||session.organizationSlug}</strong></div><div className="portal-topbar-actions">{experience.slug==="hotels"?<><Link href="/portal/notifications" className={hotelStyles.mobileAction} aria-label={`${unreadNotifications} unread notifications`}><Bell size={20}/>{unreadNotifications>0?<em>{unreadNotifications>99?"99+":unreadNotifications}</em>:null}</Link><Link href="/portal/settings" className={`${hotelStyles.mobileAction} ${hotelStyles.avatar}`} aria-label="Hotel settings">{(profile.business_name||session.organizationSlug).split(/\s+/).slice(0,2).map(word=>word[0]||"").join("").toUpperCase()}</Link></>:null}{session.isAdminPreview ? <Link prefetch={false} className="portal-button secondary" href="/dashboard/preview/exit">Exit tenant preview</Link> : null}{session.role === "manager" ? <ManagerWorkspaceSwitcher organizations={managerOrganizations} currentOrganizationId={session.organizationId}/> : null}{session.isAdminPreview ? null : <ClientLogoutButton/>}</div></header>
        {session.role === "owner" && !session.isAdminPreview && ["real-estate","photography-studio","hotels"].includes(experience.slug) ? <TrialStatusBanner organizationId={session.organizationId}/> : null}
        {session.role === "owner" && !session.isAdminPreview && profile.status === "in_progress" ? <GettingStartedChecklist sections={getOnboardingSections(profile)} /> : null}
        {session.role === "owner" && !session.isAdminPreview ? <OnboardingMilestone completed={Boolean(profile.completed_at)}/> : null}
        {children}
      </section>
      {session.isAdminPreview
        ? experience.slug === "hotels" && <Link prefetch={false} className="leo-launcher fixed bottom-6 right-6 z-[120] flex min-h-12 items-center gap-2 rounded-full border border-violet-300/30 bg-slate-950 px-4 text-sm text-white shadow-2xl" href="/dashboard/preview/exit?destination=support"><LifeBuoy size={17}/>Exit preview to open Leo</Link>
        : <TenantLeoFloatingButton/>}
    </div>
  </LeoConversationProvider>;
}
