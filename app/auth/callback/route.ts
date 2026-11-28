import { clearAdminSession } from "@/lib/admin-auth";
import { isVerifiedPlatformAdmin } from "@/lib/platform-admin-access";
import { safeAuthPath, adminAuthDestination, isAdminPath } from "@/lib/auth-navigation";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  clearClientOAuthContext,
  clearClientSession,
  clearManagerSession,
  clearPendingClientSetupSession,
  getClientAccountMode,
  getClientOAuthContext,
  getPendingClientSetupSession,
  getClientSession,
  getMembershipForOrganization,
  getPrimaryMembership,
  setClientSession,
  setManagerSession,
  setPendingClientSetupSession,
} from "@/lib/client-auth";
import { acceptOrganizationInvitation } from "@/lib/organization-membership";

function safeNext(value:string|null|undefined){
  return safeAuthPath(value);
}

function destination(origin:string,nextPath:string,txRef?:string,trialPlan?:string){
  const target=new URL(safeNext(nextPath),origin);
  if(txRef&&target.pathname==="/onboarding") target.searchParams.set("tx_ref",txRef);
  if(trialPlan==="basic") target.searchParams.set("trial","basic");
  return target;
}

export async function GET(request:NextRequest){
  const url=new URL(request.url);
  const code=url.searchParams.get("code");
  const origin=url.origin;

  if(!code){
    await clearClientOAuthContext().catch(()=>undefined);
    return NextResponse.redirect(new URL("/account/login?error=google_oauth",origin));
  }

  let context=await getClientOAuthContext();

  const supabase=await createClient();
  const {data,error}=await supabase.auth.exchangeCodeForSession(code);

  if(error||!data.user){
    await clearClientOAuthContext().catch(()=>undefined);
    return NextResponse.redirect(new URL("/account/login?error=google_oauth",origin));
  }

  const email=String(data.user.email||"").trim().toLowerCase();
  if(!email){
    await supabase.auth.signOut();
    await clearClientOAuthContext().catch(()=>undefined);
    return NextResponse.redirect(new URL("/account/login?error=google_email",origin));
  }

  if(data.user.email_confirmed_at && /^[a-f\d-]{36}$/i.test(data.user.id)){
    const {recordOnboardingMilestone}=await import("@/lib/onboarding-analytics");
    await recordOnboardingMilestone("email_verified",data.user.id);
  }
  if(!context){
    const pending=await getPendingClientSetupSession();
    if(pending?.userId===data.user.id)context={...pending,nextPath:pending.nextPath||"/portal"};
  }
  const nextPath=safeNext(context?.nextPath);
  await clearAdminSession();
  await clearClientSession();
  await clearManagerSession();
  let platformAdmin=false;
  try { platformAdmin=await isVerifiedPlatformAdmin(data.user); }
  catch { await clearClientOAuthContext().catch(()=>undefined); return NextResponse.redirect(new URL("/account/login?error=admin_access_unavailable&next=%2Fdashboard",origin)); }
  if(platformAdmin&&!context?.invitationToken){
    await clearPendingClientSetupSession();
    await clearClientOAuthContext().catch(()=>undefined);
    return NextResponse.redirect(new URL(adminAuthDestination(nextPath),origin));
  }
  if(isAdminPath(nextPath)&&!platformAdmin){
    await clearClientOAuthContext().catch(()=>undefined);
    return NextResponse.redirect(new URL("/account/login?error=admin_access_denied&next=%2Fdashboard",origin));
  }

  const accountMode=await getClientAccountMode(data.user.id);
  if(accountMode==="manager"&&!context?.invitationToken){
    await setManagerSession({userId:data.user.id,email,issuedAt:Date.now()});
    await clearClientOAuthContext().catch(()=>undefined);
    return NextResponse.redirect(new URL("/manage-organizations",origin));
  }
  let membership:Awaited<ReturnType<typeof getPrimaryMembership>>=null;

  if(context?.invitationToken){
    try{
      const accepted=await acceptOrganizationInvitation({
        userId:data.user.id,
        email,
        token:context.invitationToken,
      });
      membership=await getMembershipForOrganization(data.user.id,accepted.organization_id);
    }catch{
      await setPendingClientSetupSession({
        userId:data.user.id,
        email,
        invitationToken:context.invitationToken,
        nextPath,
        txRef:context.txRef,
        trialPlan:context.trialPlan,
        issuedAt:Date.now(),
      });
      await clearClientOAuthContext().catch(()=>undefined);
      return NextResponse.redirect(new URL("/account/setup?error=invitation",origin));
    }
  }

  if(!membership){
    membership=await getPrimaryMembership(data.user.id);
  }

  if(membership){
    if(accountMode==="manager")await setManagerSession({userId:data.user.id,email,issuedAt:Date.now()});
    await setClientSession({
      userId:data.user.id,
      email,
      organizationId:membership.organizationId,
      organizationSlug:membership.organizationSlug,
      membershipId:membership.membershipId,
      role:membership.role,
      issuedAt:Date.now(),
    });

    // Do not hand the user a dashboard redirect until the Fluxknight
    // application session is actually readable and backed by a live membership.
    const clientSession=await getClientSession().catch(()=>null);
    if(!clientSession||clientSession.userId!==data.user.id||clientSession.membershipId!==membership.membershipId){
      await clearClientOAuthContext().catch(()=>undefined);
      return NextResponse.redirect(new URL("/account/login?error=google_session",origin));
    }

    await clearClientOAuthContext().catch(()=>undefined);
    return NextResponse.redirect(destination(origin,nextPath,context?.txRef,context?.trialPlan));
  }

  if(accountMode==="manager"){
    await setManagerSession({userId:data.user.id,email,issuedAt:Date.now()});
    await clearClientOAuthContext().catch(()=>undefined);
    return NextResponse.redirect(new URL("/manage-organizations",origin));
  }

  const ownerSetup = accountMode === "organization" || context?.trialPlan === "basic" || data.user.user_metadata?.trial_plan === "basic";
  await setPendingClientSetupSession({
    userId:data.user.id,
    email,
    invitationToken:context?.invitationToken,
    nextPath:ownerSetup?"/portal":"/account/choose-mode",
    txRef:context?.txRef,
    trialPlan:context?.trialPlan||(data.user.user_metadata?.trial_plan==="basic"?"basic":""),
    issuedAt:Date.now(),
  });
  await clearClientOAuthContext().catch(()=>undefined);
  return NextResponse.redirect(new URL(ownerSetup?"/account/setup":"/account/choose-mode?source=google&new_account=1",origin));
}
