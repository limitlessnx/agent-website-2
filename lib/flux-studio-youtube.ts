import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const YOUTUBE_SCOPES = ["https://www.googleapis.com/auth/youtube.readonly","https://www.googleapis.com/auth/youtube.upload"] as const;
const SCOPE = YOUTUBE_SCOPES.join(" ");
export const ANALYTICS_SCOPES = ["https://www.googleapis.com/auth/youtube.readonly","https://www.googleapis.com/auth/yt-analytics.readonly"] as const;
type AuthorizationPurpose = "upload" | "analytics";
export function hasUploadScopes(scope: unknown){return typeof scope==="string" && YOUTUBE_SCOPES.every(item=>scope.split(/\s+/).includes(item));}
export function hasAnalyticsScopes(scope: unknown){return typeof scope==="string" && ANALYTICS_SCOPES.every(item=>scope.split(/\s+/).includes(item));}
const TTL = 10 * 60 * 1000;

type OAuthConfig = { clientId: string; clientSecret: string; callback: string; stateKey: string; handle: string; orgId: string };
export function youtubeConfig(): OAuthConfig {
  const clientId = process.env.FLUX_STUDIO_YOUTUBE_CLIENT_ID?.trim();
  const clientSecret = process.env.FLUX_STUDIO_YOUTUBE_CLIENT_SECRET?.trim();
  const callback = process.env.FLUX_STUDIO_YOUTUBE_REDIRECT_URI?.trim();
  const stateKey = process.env.FLUX_STUDIO_YOUTUBE_STATE_SECRET?.trim();
  const handle = process.env.FLUX_STUDIO_YOUTUBE_HANDLE?.trim();
  const orgId = process.env.FLUX_STUDIO_YOUTUBE_ORG_ID?.trim();
  if (process.env.VERCEL_ENV !== "production" || process.env.FLUX_STUDIO_YOUTUBE_ENABLED !== "true" || !clientId || !clientSecret || !callback || !stateKey || Buffer.byteLength(stateKey) < 32 || !handle || !/^@[A-Za-z0-9._-]{3,30}$/.test(handle) || !orgId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orgId)) throw new Error("YouTube connection is not configured");
  const url = new URL(callback);
  if(url.origin!=="https://fluxknight.space") throw new Error("Production callback origin required");
  if ((url.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && url.hostname === "localhost" && url.protocol === "http:")) || url.username || url.password || url.search || url.hash || url.pathname !== "/api/flux-studio/youtube/callback") throw new Error("Invalid YouTube callback configuration");
  return {clientId, clientSecret, callback, stateKey, handle, orgId};
}
function sign(value: string, key: string) { return createHmac("sha256", key).update(value).digest("base64url"); }
export function createYouTubeAuthorization(org: string, user: string, purpose:AuthorizationPurpose="upload") {
  const config = youtubeConfig();
  if(org !== config.orgId) throw new Error("YouTube connection is not configured for this organization");
  const verifier = randomBytes(32).toString("base64url");
  const payload = Buffer.from(JSON.stringify({time: Date.now(), nonce: randomBytes(24).toString("base64url"),purpose})).toString("base64url");
  const state = payload + "." + sign(payload + "." + org + "." + user, config.stateKey);
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  for (const [key, value] of Object.entries({client_id:config.clientId, redirect_uri:config.callback, response_type:"code", scope:purpose==="analytics"?ANALYTICS_SCOPES.join(" "):SCOPE, access_type:"offline", prompt:"consent", state, code_challenge:createHash("sha256").update(verifier).digest("base64url"), code_challenge_method:"S256"})) url.searchParams.set(key,value);
  return {url: url.toString(), state, verifier};
}
export function verifiedYouTubePurpose(state: string, cookie: string, org: string, user: string):AuthorizationPurpose|null {
  if (!state || state !== cookie) return null;
  const parts=state.split(".");
  if(parts.length !== 2) return null;
  const expected=Buffer.from(sign(parts[0]+"."+org+"."+user,youtubeConfig().stateKey));
  const actual=Buffer.from(parts[1]);
  if(actual.length!==expected.length || !timingSafeEqual(actual,expected)) return null;
  try {
    const payload=JSON.parse(Buffer.from(parts[0],"base64url").toString("utf8"));
    const age=Date.now()-payload.time;
    if(!Number.isFinite(age) || age<0 || age>TTL || typeof payload.nonce!=="string") return null;
    return payload.purpose===undefined||payload.purpose==="upload"?"upload":payload.purpose==="analytics"?"analytics":null;
  } catch { return null; }
}
export function verifyYouTubeState(state:string,cookie:string,org:string,user:string){return verifiedYouTubePurpose(state,cookie,org,user)!==null;}
export async function exchangeAndVerifyYouTube(code: string, verifier: string, purpose:AuthorizationPurpose="upload") {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) throw new Error("Invalid verifier");
  const config=youtubeConfig();
  const tokenResponse=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({code,code_verifier:verifier,client_id:config.clientId,client_secret:config.clientSecret,redirect_uri:config.callback,grant_type:"authorization_code"}),cache:"no-store",signal:AbortSignal.timeout(15000)});
  const token=await tokenResponse.json();
  if(!tokenResponse.ok || typeof token.access_token!=="string" || typeof token.refresh_token!=="string" || typeof token.scope!=="string" || !(purpose==="analytics"?hasAnalyticsScopes(token.scope):hasUploadScopes(token.scope))) throw new Error("Authorization did not grant the requested offline access");
  const get=async (filter:string) => {
    const response=await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&"+filter,{headers:{Authorization:"Bearer "+token.access_token},cache:"no-store",signal:AbortSignal.timeout(15000)});
    const body=await response.json();
    if(!response.ok || !Array.isArray(body.items)) throw new Error("Channel verification unavailable");
    return body.items as Array<{id?:unknown;snippet?:{title?:unknown;customUrl?:unknown}}>;
  };
  const [target,mine]=await Promise.all([get("forHandle="+encodeURIComponent(config.handle)),get("mine=true")]);
  const id=target.length===1 && typeof target[0].id==="string" ? target[0].id : "";
  const match=mine.find(item=>item.id===id);
  if (!id || mine.length!==1 || !match || !/^UC[A-Za-z0-9_-]{22}$/.test(id)) throw new Error("Authorized channel does not match the requested channel");
  return {channelId:id, title:typeof match.snippet?.title==="string" ? match.snippet.title : "", handle:config.handle, refreshToken:token.refresh_token, scope:token.scope as string};
}
