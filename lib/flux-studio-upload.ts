import "server-only";
import { createCipheriv,createDecipheriv,createHash,createHmac,randomBytes,timingSafeEqual } from "node:crypto";
import { youtubeConfig,hasUploadScopes } from "@/lib/flux-studio-youtube";
import { normalizeYouTubeTags } from "@/lib/flux-studio-series";
import { supabaseServerRequest } from "@/lib/supabase-server-rest";

export const CHUNK_SIZE=4*1024*1024;
const MAX_BYTES=256*1024**3;
export type UploadSession={org:string;user:string;channel:string;url:string;size:number;access:string;accessUntil:number;until:number};
type Actor={organizationId:string;userId:string};
export function normalizeUpload(input:Record<string,unknown>){
  const {title,description,size,visibility,publishAt,madeForKids,synthetic,confirmed}=input;
  if(typeof title!=="string"||!title.trim()||title.length>100||/[<>]/.test(title)||typeof description!=="string"||Buffer.byteLength(description)>5000||/[<>]/.test(description)||typeof size!=="number"||!Number.isSafeInteger(size)||size<1||size>MAX_BYTES||!["private","unlisted","public"].includes(String(visibility))||typeof madeForKids!=="boolean"||typeof synthetic!=="boolean"||confirmed!==true)throw Error("Invalid upload metadata");
  if(publishAt!=null && (visibility!=="private"||typeof publishAt!=="string"||!Number.isFinite(Date.parse(publishAt))||Date.parse(publishAt)<Date.now()+10*60*1000))throw Error("Schedule must be in the future and initially private");
  const tags=normalizeYouTubeTags(input.tags);
  return {size,metadata:{snippet:{title:title.trim(),description,categoryId:"10",...(tags.length?{tags}:{})},status:{privacyStatus:visibility,selfDeclaredMadeForKids:madeForKids,containsSyntheticMedia:synthetic,...(publishAt?{publishAt:new Date(String(publishAt)).toISOString()}:{})}}};
}
function sessionKey(){return createHash("sha256").update("flux-studio-upload-v1\0"+youtubeConfig().stateKey).digest();}
function validGoogleUri(value:string){
  const u=new URL(value);
  return u.origin==="https://www.googleapis.com"&&u.pathname==="/upload/youtube/v3/videos"&&!u.username&&!u.password&&!u.hash&&Boolean(u.searchParams.get("upload_id"));
}
export function sealSession(session:UploadSession){
  const iv=randomBytes(12), cipher=createCipheriv("aes-256-gcm",sessionKey(),iv);
  const body=Buffer.concat([cipher.update(JSON.stringify(session),"utf8"),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),body]).toString("base64url");
}
export function openSession(value:string,actor:Actor,channel:string):UploadSession{
  if(!/^[A-Za-z0-9_-]{40,12000}$/.test(value))throw Error("Invalid upload session");
  const buf=Buffer.from(value,"base64url"), decipher=createDecipheriv("aes-256-gcm",sessionKey(),buf.subarray(0,12));
  decipher.setAuthTag(buf.subarray(12,28));
  const session=JSON.parse(Buffer.concat([decipher.update(buf.subarray(28)),decipher.final()]).toString("utf8")) as UploadSession;
  if(session.org!==actor.organizationId||session.user!==actor.userId||session.channel!==channel||session.until<=Date.now()||!validGoogleUri(session.url)||!Number.isSafeInteger(session.size)||session.size<1||session.size>MAX_BYTES)throw Error("Upload session unavailable");
  return session;
}
export async function refreshUploadAccess(actor:Actor,channel:string){
  const config=youtubeConfig();
  if(config.orgId!==actor.organizationId||!/^UC[A-Za-z0-9_-]{22}$/.test(channel))throw Error("Wrong channel");
  const credential=await supabaseServerRequest<{refresh_token?:string;scope?:string}>("rpc/get_organization_integration_credentials",{method:"POST",body:JSON.stringify({p_organization_id:actor.organizationId,p_provider:"flux_studio_youtube"})});
  if(!credential.refresh_token||!hasUploadScopes(credential.scope))throw Error("Reconnect YouTube");
  const response=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,refresh_token:credential.refresh_token,grant_type:"refresh_token"}),cache:"no-store",signal:AbortSignal.timeout(15000)});
  const token=await response.json();
  if(!response.ok||typeof token.access_token!=="string"||(token.scope&&!hasUploadScopes(token.scope))||typeof token.expires_in!=="number"||token.expires_in<120)throw Error("Reconnect YouTube");
  const check=await fetch("https://www.googleapis.com/youtube/v3/channels?part=id&mine=true",{headers:{Authorization:"Bearer "+token.access_token},cache:"no-store",signal:AbortSignal.timeout(15000)});
  const actual=await check.json();
  if(!check.ok||!Array.isArray(actual.items)||actual.items.length!==1||actual.items[0]?.id!==channel)throw Error("Channel verification failed");
  return {access:token.access_token as string,accessUntil:Date.now()+(Math.min(token.expires_in,3600)-60)*1000};
}
export async function beginUpload(actor:Actor,channel:string,input:Record<string,unknown>){
  const {size,metadata}=normalizeUpload(input);
  const auth=await refreshUploadAccess(actor,channel);
  const response=await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=false",{method:"POST",headers:{Authorization:"Bearer "+auth.access,"content-type":"application/json","X-Upload-Content-Type":"video/mp4","X-Upload-Content-Length":String(size)},body:JSON.stringify(metadata),cache:"no-store",redirect:"manual",signal:AbortSignal.timeout(30000)});
  const url=response.headers.get("location")||"";
  if(!response.ok||!validGoogleUri(url))throw Error("YouTube upload could not start");
  return sealSession({org:actor.organizationId,user:actor.userId,channel,url,size,...auth,until:Date.now()+24*60*60*1000});
}
export function validateChunk(size:number,offset:number,length:number){
  if(!Number.isSafeInteger(offset)||offset<0||offset>=size||offset%CHUNK_SIZE!==0&&offset%(256*1024)!==0||!Number.isSafeInteger(length)||length<1||length>CHUNK_SIZE||offset+length>size||offset+length<size&&length%(256*1024)!==0)throw Error("Invalid upload range");
}
export async function transferUpload(actor:Actor,channel:string,value:string,offset?:number,bytes?:ArrayBuffer){
  let session=openSession(value,actor,channel);
  if(session.accessUntil<=Date.now())session={...session,...await refreshUploadAccess(actor,channel)};
  if(bytes!==undefined){if(offset===undefined)throw Error("Offset required");validateChunk(session.size,offset,bytes.byteLength);}
  const headers:Record<string,string>={Authorization:"Bearer "+session.access,"Content-Range":bytes!==undefined?`bytes ${offset}-${offset!+bytes.byteLength-1}/${session.size}`:`bytes */${session.size}`};
  if(bytes!==undefined)headers["Content-Type"]="video/mp4";
  const response=await fetch(session.url,{method:"PUT",headers,body:bytes??new ArrayBuffer(0),redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(90000)});
  if(response.status===308){
    const range=response.headers.get("range");
    const next=range?Number(/^bytes=0-(\d+)$/.exec(range)?.[1])+1:0;
    if(!Number.isSafeInteger(next)||next<0||next>=session.size||next%(256*1024)!==0)throw Error("Unexpected YouTube upload offset");
    return {state:"uploading" as const,next,session:sealSession(session)};
  }
  if(!response.ok)throw Error("Upload interrupted. Resume the same session.");
  const video=await response.json();
  if(typeof video.id!=="string"||! /^[A-Za-z0-9_-]{11}$/.test(video.id)||video.snippet?.channelId!==channel)throw Error("Upload receipt could not be verified. Check YouTube Studio before retrying.");
  return {state:"uploaded" as const,videoId:video.id,thumbnailReceipt:signThumbnailReceipt(actor,channel,video.id),privacy:video.status?.privacyStatus,publishAt:video.status?.publishAt};
}

export const THUMBNAIL_MAX_BYTES=2*1024*1024;
function thumbnailMac(payload:string){return createHmac("sha256",sessionKey()).update("flux-studio-thumbnail-v1\0").update(payload).digest();}
export function signThumbnailReceipt(actor:Actor,channel:string,videoId:string){
  const payload=Buffer.from(JSON.stringify([actor.organizationId,actor.userId,channel,videoId,Date.now()+30*60_000])).toString("base64url");
  return payload+"."+thumbnailMac(payload).toString("base64url");
}
export function thumbnailTarget(actor:Actor,channel:string,receipt:string){
  if(!/^[\w-]{40,800}\.[\w-]{43}$/.test(receipt))throw Error("Invalid thumbnail receipt");
  const [payload,tag]=receipt.split(".");
  const sig=Buffer.from(tag,"base64url");
  if(sig.length!==32||!timingSafeEqual(sig,thumbnailMac(payload)))throw Error("Invalid thumbnail receipt");
  const [org,user,issuedChannel,id,expiry]=JSON.parse(Buffer.from(payload,"base64url").toString());
  if(org!==actor.organizationId||user!==actor.userId||issuedChannel!==channel||!/^[-_A-Za-z0-9]{11}$/.test(id)||expiry<=Date.now())throw Error("Thumbnail receipt expired or does not match this upload");
  return id as string;
}
export async function setUploadedVideoThumbnail(actor:Actor,channel:string,receipt:string,bytes:ArrayBuffer){
  const videoId=thumbnailTarget(actor,channel,receipt);
  const b=new Uint8Array(bytes);
  if(b.length<4||b.length>THUMBNAIL_MAX_BYTES||b[0]!==255||b[1]!==216||b[b.length-2]!==255||b[b.length-1]!==217)throw Error("Invalid JPEG");
  const {access}=await refreshUploadAccess(actor,channel);
  const url=new URL("https://youtube.googleapis.com/upload/youtube/v3/thumbnails/set");
  url.search=new URLSearchParams({videoId,uploadType:"media"}).toString();
  const result=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+access,"Content-Type":"image/jpeg"},body:bytes,signal:AbortSignal.timeout(20000),redirect:"manual",cache:"no-store"});
  if(!result.ok)throw Error("YouTube did not accept the thumbnail");
}
