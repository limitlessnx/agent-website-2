import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const READ_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
const UPLOAD_SCOPE = "https://www.googleapis.com/auth/youtube.upload";
export const YOUTUBE_SCOPES = `${READ_SCOPE} ${UPLOAD_SCOPE}`;
const LIVE_CALLBACK = "https://fluxknight.space/api/flux-studio/youtube/callback";
const TTL = 10 * 60 * 1000;

type OAuthConfig = { clientId: string; clientSecret: string; callback: string; stateKey: string; handle: string; orgId: string };
export function youtubeConfig(): OAuthConfig {
  const clientId = process.env.FLUX_STUDIO_YOUTUBE_CLIENT_ID?.trim();
  const clientSecret = process.env.FLUX_STUDIO_YOUTUBE_CLIENT_SECRET?.trim();
  const callback = process.env.FLUX_STUDIO_YOUTUBE_REDIRECT_URI?.trim();
  const stateKey = process.env.FLUX_STUDIO_YOUTUBE_STATE_SECRET?.trim();
  const handle = process.env.FLUX_STUDIO_YOUTUBE_HANDLE?.trim();
  const orgId = process.env.FLUX_STUDIO_YOUTUBE_ORG_ID?.trim();
  if (process.env.FLUX_STUDIO_YOUTUBE_ENABLED !== "true" || !clientId || !clientSecret || !callback || !stateKey || Buffer.byteLength(stateKey) < 32 || !handle || !/^@[A-Za-z0-9._-]{3,30}$/.test(handle) || !orgId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orgId)) throw new Error("YouTube connection is not configured");
  const url = new URL(callback);
  if ((url.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && url.hostname === "localhost" && url.protocol === "http:")) || url.username || url.password || url.search || url.hash || url.pathname !== "/api/flux-studio/youtube/callback") throw new Error("Invalid YouTube callback configuration");
  if (callback !== LIVE_CALLBACK || handle.toLowerCase() !== "@limitlessmindhaven" || process.env.FLUX_STUDIO_YOUTUBE_PUBLISHER_READY !== "true") throw new Error("Production YouTube publishing is not ready");
  return {clientId, clientSecret, callback, stateKey, handle, orgId};
}
function sign(value: string, key: string) { return createHmac("sha256", key).update(value).digest("base64url"); }
export function createYouTubeAuthorization(org: string, user: string) {
  const config = youtubeConfig();
  if(org !== config.orgId) throw new Error("YouTube connection is not configured for this organization");
  const verifier = randomBytes(32).toString("base64url");
  const payload = Buffer.from(JSON.stringify({time: Date.now(), nonce: randomBytes(24).toString("base64url")})).toString("base64url");
  const state = payload + "." + sign(payload + "." + org + "." + user, config.stateKey);
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  for (const [key, value] of Object.entries({client_id:config.clientId, redirect_uri:config.callback, response_type:"code", scope:YOUTUBE_SCOPES, access_type:"offline", prompt:"consent", state, code_challenge:createHash("sha256").update(verifier).digest("base64url"), code_challenge_method:"S256"})) url.searchParams.set(key,value);
  return {url: url.toString(), state, verifier};
}
export function verifyYouTubeState(state: string, cookie: string, org: string, user: string) {
  if (!state || state !== cookie) return false;
  const parts=state.split(".");
  if(parts.length !== 2) return false;
  const expected=Buffer.from(sign(parts[0]+"."+org+"."+user,youtubeConfig().stateKey));
  const actual=Buffer.from(parts[1]);
  if(actual.length!==expected.length || !timingSafeEqual(actual,expected)) return false;
  try {
    const payload=JSON.parse(Buffer.from(parts[0],"base64url").toString("utf8"));
    const age=Date.now()-payload.time;
    return Number.isFinite(age) && age>=0 && age<=TTL && typeof payload.nonce==="string";
  } catch { return false; }
}
export async function exchangeAndVerifyYouTube(code: string, verifier: string) {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) throw new Error("Invalid verifier");
  const config=youtubeConfig();
  const tokenResponse=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({code,code_verifier:verifier,client_id:config.clientId,client_secret:config.clientSecret,redirect_uri:config.callback,grant_type:"authorization_code"}),cache:"no-store",signal:AbortSignal.timeout(15000)});
  const token=await tokenResponse.json();
  if(!tokenResponse.ok || typeof token.access_token!=="string" || typeof token.refresh_token!=="string" || typeof token.scope!=="string" || !YOUTUBE_SCOPES.split(" ").every(scope=>token.scope.split(/\s+/).includes(scope))) throw new Error("Authorization did not grant offline channel read and upload access");
  const get=async (filter:string) => {
    const response=await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&"+filter,{headers:{Authorization:"Bearer "+token.access_token},cache:"no-store",signal:AbortSignal.timeout(15000)});
    const body=await response.json();
    if(!response.ok || !Array.isArray(body.items)) throw new Error("Channel verification unavailable");
    return body.items as Array<{id?:unknown;snippet?:{title?:unknown;customUrl?:unknown}}>;
  };
  const [target,mine]=await Promise.all([get("forHandle="+encodeURIComponent(config.handle)),get("mine=true")]);
  const id=target.length===1 && typeof target[0].id==="string" ? target[0].id : "";
  const match=mine.find(item=>item.id===id);
  if (!id || !match || !/^UC[A-Za-z0-9_-]{22}$/.test(id)) throw new Error("Authorized channel does not match the requested channel");
  return {channelId:id, title:typeof match.snippet?.title==="string" ? match.snippet.title : "", handle:config.handle, refreshToken:token.refresh_token, scope:YOUTUBE_SCOPES};
}
