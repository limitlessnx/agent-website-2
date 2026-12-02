import { cookies } from "next/headers";
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { getAdminSession } from "@/lib/admin-auth";
import { supabaseServerRequest } from "@/lib/supabase-server-rest";
import { resolveSupabaseUrl } from "@/lib/supabase/config";

const CLIENT_COOKIE="fluxknight_client_session";
const CLIENT_SETUP_COOKIE="fluxknight_client_setup";
const CLIENT_OAUTH_CONTEXT_COOKIE="fluxknight_oauth_context";
const CLIENT_MANAGER_COOKIE="fluxknight_manager_session";
const CLIENT_SESSION_TTL=60*60*24*7;
const CLIENT_SETUP_TTL=60*60;
const CLIENT_OAUTH_CONTEXT_TTL=60*10;
const CLIENT_PASSWORD_RESET_COOKIE="fluxknight_password_reset";
const CLIENT_PASSWORD_RESET_TTL=60*10;
// A new root-scoped name avoids legacy cookies shadowing the selected preview.
const CLIENT_ADMIN_PREVIEW_COOKIE="fluxknight_admin_tenant_preview_v2";
const CLIENT_ADMIN_PREVIEW_TTL=60*60;

type SupabaseAuthUser={id:string;email?:string;email_confirmed_at?:string|null;user_metadata?:Record<string,unknown>};
type SupabaseAuthResponse={access_token?:string;refresh_token?:string;expires_in?:number;user?:SupabaseAuthUser;error?:string;error_description?:string;msg?:string};
export type ClientSession={userId:string;email:string;organizationId:string;organizationSlug:string;membershipId:string;role:string;issuedAt:number;isAdminPreview?:boolean};
export type PendingClientSetupSession={userId:string;email:string;invitationToken?:string;nextPath?:string;txRef?:string;trialPlan?:""|"basic";issuedAt:number};
export type ClientOAuthContext={nextPath:string;txRef?:string;trialPlan?:""|"basic";invitationToken?:string;issuedAt:number};
export type ClientManagerSession={userId:string;email:string;issuedAt:number};
export type PendingPasswordReset={accessToken:string;refreshToken?:string;nextPath?:string;issuedAt:number};
type MembershipRow={id:string;organization_id:string;status:string;organizations:{slug:string}|{slug:string}[]|null;membership_roles:Array<{roles:{slug:string}|{slug:string}[]|null}>};

function projectRefFromUrl(value:string){try{return new URL(value).hostname.match(/^([a-z0-9]+)\.supabase\.co$/i)?.[1]||""}catch{return""}}
function projectRefFromKey(value:string){if(!value||!value.includes("."))return"";try{return String((JSON.parse(Buffer.from(value.split(".")[1],"base64url").toString("utf8")) as {ref?:string}).ref||"")}catch{return""}}
function authConfig(){
 const url=resolveSupabaseUrl(process.env.FLUXKNIGHT_SUPABASE_URL||process.env.LIMITLESS_SUPABASE_URL||process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"");
 const anonKey=(process.env.FLUXKNIGHT_SUPABASE_ANON_KEY||process.env.LIMITLESS_SUPABASE_ANON_KEY||process.env.SUPABASE_ANON_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY||process.env.SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||"").trim();
 if(!url||!anonKey)throw new Error("Fluxknight authentication is not configured.");
 const urlProjectRef=projectRefFromUrl(url),keyProjectRef=projectRefFromKey(anonKey);
 if(urlProjectRef&&keyProjectRef&&urlProjectRef!==keyProjectRef)throw new Error(`Fluxknight Supabase configuration mismatch: the URL belongs to project ${urlProjectRef}, but the authentication key belongs to ${keyProjectRef}.`);
 return{url,anonKey,projectRef:urlProjectRef||keyProjectRef};
}
function sessionSecret(){return process.env.CLIENT_SESSION_SECRET||process.env.ADMIN_SESSION_SECRET||process.env.LIMITLESS_ADMIN_PASSWORD||"development-client-session-secret"}
function sign(value:string){return createHmac("sha256",sessionSecret()).update(value).digest("base64url")}
function safeEqual(left:string,right:string){const a=Buffer.from(left),b=Buffer.from(right);return a.length===b.length&&timingSafeEqual(a,b)}
function normalizeRelation<T>(value:T|T[]|null):T|null{if(!value)return null;return Array.isArray(value)?value[0]||null:value}
function createSignedToken(value:Record<string,unknown>){const payload=Buffer.from(JSON.stringify(value)).toString("base64url");return`${payload}.${sign(payload)}`}
function readSignedToken<T>(token:string|undefined,ttlSeconds:number):T|null{if(!token)return null;const[payload,signature]=token.split(".");if(!payload||!signature||!safeEqual(signature,sign(payload)))return null;try{const value=JSON.parse(Buffer.from(payload,"base64url").toString("utf8")) as T&{issuedAt?:number};if(!value.issuedAt||Date.now()-value.issuedAt>ttlSeconds*1000)return null;return value}catch{return null}}
async function authRequest(path:string,body:Record<string,unknown>){const{url,anonKey,projectRef}=authConfig();let response:Response;try{response=await fetch(`${url}/auth/v1/${path}`,{method:"POST",headers:{apikey:anonKey,Authorization:`Bearer ${anonKey}`,"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store"})}catch(error){console.error("Fluxknight Supabase Auth connection failed",{projectRef,error:error instanceof Error?error.message:String(error)});throw new Error("Account service is temporarily unavailable.")}const result=(await response.json().catch(()=>({}))) as SupabaseAuthResponse;if(!response.ok)throw new Error(result.error_description||result.msg||result.error||"Authentication failed.");return result}

export async function signUpClient(email:string,password:string,fullName:string,onboarding?:{companyName?:string;companySlug?:string;templateSlug?:string;agentFamilyName?:string;trialPlan?:""|"basic";redirectOrigin?:string}){
 const {createClient}=await import("@/lib/supabase/server");
 const supabase=await createClient();
 const callback=new URL("/auth/callback",onboarding?.redirectOrigin||process.env.NEXT_PUBLIC_SITE_URL||"https://fluxknight.space");
 const {data,error}=await supabase.auth.signUp({email,password,options:{emailRedirectTo:callback.toString(),data:{full_name:fullName,trial_plan:onboarding?.trialPlan||"",company_name:onboarding?.companyName||"",company_slug:onboarding?.companySlug||"",template_slug:onboarding?.templateSlug||"",agent_family_name:onboarding?.agentFamilyName||onboarding?.companyName||""}}});
 // Keep duplicate-signup responses indistinguishable from unverified signups.
 // The placeholder cannot match a verified Auth identity; it must never create analytics.
 if(error && (error.code==="user_already_exists" || error.code==="email_exists")) return {user:{id:randomUUID(),email,identities:[]},access_token:undefined};
 if(error)throw new Error(error.message);
 if(data.user?.id && data.user.identities?.length){
  const {recordOnboardingMilestone}=await import("@/lib/onboarding-analytics");
  await recordOnboardingMilestone("registration_started",data.user.id);
  await recordOnboardingMilestone("account_created",data.user.id);
 }
 return {...(data.session||{}),user:data.user||undefined};
}
export async function resendClientVerification(email:string,redirectOrigin?:string){
 const {createClient}=await import("@/lib/supabase/server");
 const supabase=await createClient();
 const {error}=await supabase.auth.resend({type:"signup",email,options:{emailRedirectTo:new URL("/auth/callback",redirectOrigin||process.env.NEXT_PUBLIC_SITE_URL||"https://fluxknight.space").toString()}});
 if(error)throw new Error(error.message);
}
export async function signInClient(email:string,password:string){
 const result=await authRequest("token?grant_type=password",{email,password});
 if(result.user?.email_confirmed_at){const {recordOnboardingMilestone}=await import("@/lib/onboarding-analytics");await recordOnboardingMilestone("email_verified",result.user.id);}
 return result;
}

type SupabaseAdminUser={id:string;email?:string;user_metadata?:Record<string,unknown>};
type SupabaseAdminUsersResponse={users?:SupabaseAdminUser[]};

async function adminAuthUsersRequest(path:string){
 const{url,projectRef}=authConfig();
 const adminKey=(process.env.FLUXKNIGHT_SUPABASE_SERVICE_ROLE_KEY||process.env.LIMITLESS_SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SECRET_KEY||"").trim();
 if(!adminKey) return null;
 try{
  const response=await fetch(`${url}/auth/v1/admin/${path}`,{headers:{apikey:adminKey,Authorization:`Bearer ${adminKey}`},cache:"no-store"});
  if(!response.ok){
   console.error("Fluxknight Supabase admin auth lookup failed",{projectRef,status:response.status});
   return null;
  }
  return(await response.json()) as SupabaseAdminUsersResponse;
 }catch(error){
  console.error("Fluxknight Supabase admin auth lookup connection failed",{projectRef,error:error instanceof Error?error.message:String(error)});
  return null;
 }
}

export async function clientAccountExists(email:string){
 const normalized=email.trim().toLowerCase();
 if(!normalized) return null;
 const result=await adminAuthUsersRequest("users?page=1&per_page=1000");
 if(!result?.users) return null;
 return result.users.some(user=>String(user.email||"").trim().toLowerCase()===normalized);
}
function membershipSnapshot(membership:MembershipRow){const organization=normalizeRelation(membership.organizations);const role=normalizeRelation(membership.membership_roles?.[0]?.roles||null);return{membershipId:membership.id,organizationId:membership.organization_id,organizationSlug:organization?.slug||"",role:role?.slug||"team-member"}}
export async function getMembershipForOrganization(userId:string,organizationId:string){const rows=await supabaseServerRequest<MembershipRow[]>(`organization_memberships?user_id=eq.${encodeURIComponent(userId)}&organization_id=eq.${encodeURIComponent(organizationId)}&status=eq.active&select=id,organization_id,status,organizations(slug),membership_roles(roles(slug))&limit=1`);return rows[0]?membershipSnapshot(rows[0]):null}
export async function getActiveManagerOrganizations(userId:string){
 const rows=await supabaseServerRequest<Array<{
  id:string;
  organization_id:string;
  status:string;
  organizations:{id:string;name:string;slug:string}|{id:string;name:string;slug:string}[]|null;
  membership_roles:Array<{roles:{slug:string}|{slug:string}[]|null}>;
 }>>(`organization_memberships?user_id=eq.${encodeURIComponent(userId)}&status=eq.active&organizations.status=eq.active&select=id,organization_id,status,organizations!inner(id,name,slug),membership_roles(roles(slug))&order=created_at.asc`);
 return rows.map(row=>{
   const organization=normalizeRelation(row.organizations);
   const role=normalizeRelation(row.membership_roles?.[0]?.roles||null);
   return {
     membershipId:row.id,
     organizationId:row.organization_id,
     organizationName:organization?.name||"Organization",
     organizationSlug:organization?.slug||"",
     role:role?.slug||"team-member",
   };
 });
}
export async function getPrimaryMembership(userId:string){const rows=await supabaseServerRequest<MembershipRow[]>(`organization_memberships?user_id=eq.${encodeURIComponent(userId)}&status=eq.active&select=id,organization_id,status,organizations(slug),membership_roles(roles(slug))&order=created_at.asc&limit=1`);return rows[0]?membershipSnapshot(rows[0]):null}
export function createClientSessionToken(session:ClientSession){return createSignedToken(session)}
export function verifyClientSessionToken(token?:string):ClientSession|null{const session=readSignedToken<ClientSession>(token,CLIENT_SESSION_TTL);if(!session?.userId||!session.organizationId||!session.membershipId)return null;return session}
export function createAdminTenantPreviewToken(organizationId:string){return createSignedToken({organizationId,issuedAt:Date.now(),isAdminPreview:true})}
function verifyAdminTenantPreviewToken(token?:string){const preview=readSignedToken<{organizationId:string;issuedAt:number;isAdminPreview:true}>(token,CLIENT_ADMIN_PREVIEW_TTL);return preview?.isAdminPreview&&preview.organizationId?preview:null}
export async function setAdminTenantPreview(organizationId:string){const store=await cookies();store.set(CLIENT_ADMIN_PREVIEW_COOKIE,createAdminTenantPreviewToken(organizationId),{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",maxAge:CLIENT_ADMIN_PREVIEW_TTL,path:"/"})}
export async function clearAdminTenantPreview(){const store=await cookies();store.set(CLIENT_ADMIN_PREVIEW_COOKIE,"",{httpOnly:true,sameSite:process.env.NODE_ENV==="production"?"none":"lax",secure:process.env.NODE_ENV==="production",maxAge:0,path:"/"})}
export async function setClientSession(session:ClientSession){const store=await cookies();store.set(CLIENT_COOKIE,createClientSessionToken(session),{httpOnly:true,sameSite:process.env.NODE_ENV==="production"?"none":"lax",secure:process.env.NODE_ENV==="production",maxAge:CLIENT_SESSION_TTL,path:"/"});store.delete(CLIENT_SETUP_COOKIE)}
export async function setPendingClientSetupSession(session:PendingClientSetupSession){const store=await cookies();store.set(CLIENT_SETUP_COOKIE,createSignedToken(session),{httpOnly:true,sameSite:process.env.NODE_ENV==="production"?"none":"lax",secure:process.env.NODE_ENV==="production",maxAge:CLIENT_SETUP_TTL,path:"/"})}
export async function setClientOAuthContext(context:ClientOAuthContext){const store=await cookies();store.set(CLIENT_OAUTH_CONTEXT_COOKIE,createSignedToken(context),{httpOnly:true,sameSite:process.env.NODE_ENV==="production"?"none":"lax",secure:process.env.NODE_ENV==="production",maxAge:CLIENT_OAUTH_CONTEXT_TTL,path:"/"})}
export async function getClientOAuthContext(){const store=await cookies();const context=readSignedToken<ClientOAuthContext>(store.get(CLIENT_OAUTH_CONTEXT_COOKIE)?.value,CLIENT_OAUTH_CONTEXT_TTL);if(!context?.nextPath)return null;return context}
export async function clearClientOAuthContext(){const store=await cookies();store.delete(CLIENT_OAUTH_CONTEXT_COOKIE)}
export async function getClientAccountMode(userId:string):Promise<"organization"|"manager"|null>{
 const rows=await supabaseServerRequest<Array<{account_mode?:string}>>(`client_account_profiles?user_id=eq.${encodeURIComponent(userId)}&select=account_mode&limit=1`).catch(()=>[]);
 const mode=rows[0]?.account_mode;
 return mode==="manager"?"manager":mode==="organization"?"organization":null;
}
export async function setClientAccountMode(userId:string,accountMode:"organization"|"manager"){
 await supabaseServerRequest("client_account_profiles",{method:"POST",body:JSON.stringify({user_id:userId,account_mode:accountMode})}).catch(async()=>{
   await supabaseServerRequest(`client_account_profiles?user_id=eq.${encodeURIComponent(userId)}`,{method:"PATCH",body:JSON.stringify({account_mode:accountMode,updated_at:new Date().toISOString()})});
 });
}
export async function setManagerSession(session:ClientManagerSession){const store=await cookies();store.set(CLIENT_MANAGER_COOKIE,createSignedToken(session),{httpOnly:true,sameSite:process.env.NODE_ENV==="production"?"none":"lax",secure:process.env.NODE_ENV==="production",maxAge:CLIENT_SESSION_TTL,path:"/"});store.delete(CLIENT_SETUP_COOKIE)}
export async function getManagerSession(){const store=await cookies();const session=readSignedToken<ClientManagerSession>(store.get(CLIENT_MANAGER_COOKIE)?.value,CLIENT_SESSION_TTL);return session?.userId&&session?.email?session:null}
export async function clearManagerSession(){const store=await cookies();store.delete(CLIENT_MANAGER_COOKIE)}
export async function setPendingPasswordReset(session:PendingPasswordReset){const store=await cookies();store.set(CLIENT_PASSWORD_RESET_COOKIE,createSignedToken(session),{httpOnly:true,sameSite:process.env.NODE_ENV==="production"?"none":"lax",secure:process.env.NODE_ENV==="production",maxAge:CLIENT_PASSWORD_RESET_TTL,path:"/"})}
export async function getPendingPasswordReset(){const store=await cookies();const session=readSignedToken<PendingPasswordReset>(store.get(CLIENT_PASSWORD_RESET_COOKIE)?.value,CLIENT_PASSWORD_RESET_TTL);if(!session?.accessToken)return null;return session}
export async function clearPendingPasswordReset(){const store=await cookies();store.delete(CLIENT_PASSWORD_RESET_COOKIE)}
export async function getPendingClientSetupSession(){const store=await cookies();const session=readSignedToken<PendingClientSetupSession>(store.get(CLIENT_SETUP_COOKIE)?.value,CLIENT_SETUP_TTL);if(!session?.userId||!session.email)return null;return session}
export async function clearPendingClientSetupSession(){const store=await cookies();store.delete(CLIENT_SETUP_COOKIE)}
async function getAdminPreviewSession(store: Awaited<ReturnType<typeof cookies>>): Promise<ClientSession | null> {
 const token=store.get(CLIENT_ADMIN_PREVIEW_COOKIE)?.value;
 const preview=verifyAdminTenantPreviewToken(token);
 const admin=preview?await getAdminSession():null;
 if(!preview||!admin)return null;
 const organizations=await supabaseServerRequest<Array<{id:string;slug:string}>>(`organizations?id=eq.${encodeURIComponent(preview.organizationId)}&select=id,slug&limit=1`).catch(()=>[]);
 const organization=organizations[0];
 if(!organization)return null;
 return {userId:`admin-preview:${admin.email}`,email:admin.email,organizationId:organization.id,organizationSlug:organization.slug,membershipId:`admin-preview:${organization.id}`,role:"super-admin-preview",issuedAt:preview.issuedAt,isAdminPreview:true};
}
export async function getClientSession(){
 const store=await cookies();
 const preview=await getAdminPreviewSession(store);
 if(preview)return preview;
 const signed=verifyClientSessionToken(store.get(CLIENT_COOKIE)?.value);
 if(!signed){
  return null;
 }
 const rows=await supabaseServerRequest<MembershipRow[]>(`organization_memberships?id=eq.${encodeURIComponent(signed.membershipId)}&user_id=eq.${encodeURIComponent(signed.userId)}&organization_id=eq.${encodeURIComponent(signed.organizationId)}&status=eq.active&organizations.status=eq.active&select=id,organization_id,status,organizations!inner(slug,status),membership_roles(roles(slug))&limit=1`);
 const live=rows[0]?membershipSnapshot(rows[0]):null;
 if(!live){
  return null;
 }
 return {
   ...signed,
   organizationId:live.organizationId,
   organizationSlug:live.organizationSlug,
   membershipId:live.membershipId,
   role:live.role,
 };
}
export async function clearClientSession(){const store=await cookies();store.delete(CLIENT_COOKIE)}
