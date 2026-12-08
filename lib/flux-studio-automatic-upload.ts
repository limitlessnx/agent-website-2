import "server-only";
import { randomUUID,timingSafeEqual } from "node:crypto";
import { youtubeConfig } from "@/lib/flux-studio-youtube";
import { beginUpload,transferUpload,CHUNK_SIZE } from "@/lib/flux-studio-upload";
import { getServerSupabaseConfig,supabaseServerRequest } from "@/lib/supabase-server-rest";

const ORIGIN = "https://fluxknight.space";
const BUCKET = "flux-studio-video-queue";
const PART_BYTES = 40*1024*1024;
const ETAG = /^"?[a-fA-F0-9]{32}(-[0-9]{1,6})?"?$/;
const SHA = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const CHANNEL = /^UC[A-Za-z0-9_-]{22}$/;
const VIDEO = /^[A-Za-z0-9_-]{11}$/;
type Job = {
  id:string; organization_id:string; channel_id:string; sha256:string; storage_etag:string|null;
  storage_parts:Array<{size:number;etag:string}>|null;
  size_bytes:number; title:string; description:string; not_before:string; session_ciphertext:string|null;
  visibility:'private'|'public'; publish_at:string|null;
  plan_week:string; media_duration_seconds:number; quality_sha256:string; rights_verified:boolean; technical_pass:boolean;
  tags:string[];
};
type Integration = { configuration?: { channel_id?:string; channel_handle?:string; access?:string; upload_authorized?:boolean } };
type Result = Awaited<ReturnType<typeof transferUpload>>;

export function authorizedFluxStudioWorker(request: Request) {
  const secret = process.env.FLUX_STUDIO_AUTOMATIC_WORKER_SECRET?.trim() || "";
  if (process.env.VERCEL_ENV !== "production" ||
      process.env.FLUX_STUDIO_AUTOMATIC_WORKER_ENABLED !== "true" ||
      new URL(request.url).origin !== ORIGIN || secret.length < 32) return false;
  const candidate = request.headers.get("authorization") || "";
  const expected = "Bearer " + secret;
  return candidate.length === expected.length &&
    Buffer.byteLength(candidate) === Buffer.byteLength(expected) &&
    timingSafeEqual(Buffer.from(candidate),Buffer.from(expected));
}

export function validateJob(job: Job, orgId: string, channelId: string) {
  if (!UUID.test(job.id) || !UUID.test(orgId) || job.organization_id !== orgId ||
      job.channel_id !== channelId || !CHANNEL.test(channelId) || !SHA.test(job.sha256) ||
      !Number.isSafeInteger(job.size_bytes) || job.size_bytes < 1 || job.size_bytes > 1073741824 ||
      !Number.isFinite(Date.parse(job.not_before)) || Date.parse(job.not_before) > Date.now()) {
    throw Error("Queue validation failed");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(job.plan_week) || !Number.isInteger(job.media_duration_seconds) ||
      job.media_duration_seconds < 1 || !SHA.test(job.quality_sha256) || !job.rights_verified || !job.technical_pass ||
      !Array.isArray(job.tags) || job.tags.length>20 || job.tags.some(t=>typeof t!=="string" || !t.trim() || t.includes(",") || /[<>]/.test(t)) ||
      job.tags.join(", ").length>500) throw Error("Plan or quality evidence is unavailable");
  if (!["private","public"].includes(job.visibility) || (job.publish_at !== null &&
      (job.visibility !== "public" || !Number.isFinite(Date.parse(job.publish_at)) ||
        Date.parse(job.publish_at) < Date.parse(job.not_before)+600000))) throw Error("Invalid publication policy");
  if (job.storage_parts == null) {
    if (typeof job.storage_etag !== "string" || !ETAG.test(job.storage_etag)) throw Error("Invalid source ETag");
  } else {
    const parts = job.storage_parts;
    if (job.storage_etag !== null || !Array.isArray(parts) || parts.length !== Math.ceil(job.size_bytes/PART_BYTES) ||
        parts.some((p,i)=>!p || !Number.isSafeInteger(p.size) || p.size !== Math.min(PART_BYTES,job.size_bytes-i*PART_BYTES) ||
          typeof p.etag !== "string" || !ETAG.test(p.etag))) throw Error("Invalid split source manifest");
  }
}

export function storageRange(job: Job, offset: number) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset >= job.size_bytes) throw Error("Invalid source offset");
  const ordinal = Math.floor(offset/PART_BYTES);
  const part = job.storage_parts?.[ordinal];
  const start = part ? offset-ordinal*PART_BYTES : offset;
  const total = part?.size ?? job.size_bytes;
  const end = Math.min(total,start+CHUNK_SIZE)-1;
  return {
    suffix:part ? ".part-"+String(ordinal).padStart(3,"0") : ".mp4",
    start,end,total,etag:part?.etag ?? job.storage_etag ?? "",
  };
}

export function assertStorageRange(headers: Headers, from: number, end: number, total: number, etag: string) {
  const exact = "bytes " + from + "-" + end + "/" + total;
  if (headers.get("content-range") !== exact ||
      headers.get("etag")?.replace(/^"|"$/g,"") !== etag.replace(/^"|"$/g,"") ||
      Number(headers.get("content-length")) !== end-from+1) throw Error("Storage object validation failed");
}

async function readStorageRange(job: Job, from: number) {
  const { url,key } = getServerSupabaseConfig();
  if (!key) throw Error("Storage not configured");
  const {start,end,total,etag,suffix}=storageRange(job,from);
  const resource = url + "/storage/v1/object/authenticated/" + BUCKET + "/" + job.organization_id + "/" + job.sha256 + suffix;
  const response = await fetch(resource,{
    headers:{ Authorization:"Bearer " + key, apikey:key, Range:`bytes=${start}-${end}` },
    cache:"no-store",redirect:"error",signal:AbortSignal.timeout(20_000),
  });
  if (response.status !== 206) { await response.body?.cancel(); throw Error("Storage object validation failed"); }
  try { assertStorageRange(response.headers,start,end,total,etag); }
  catch (error) { await response.body?.cancel(); throw error; }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== end-start+1) throw Error("Storage object size mismatch");
  if (from === 0 && (bytes.byteLength < 12 || Buffer.from(bytes).subarray(4,8).toString() !== "ftyp")) {
    throw Error("Storage object is not an MP4");
  }
  return bytes;
}

async function update(job: Job, lease: string, patch: Record<string,unknown>) {
  const rows = await supabaseServerRequest<Array<{id:string}>>(
    `flux_studio_youtube_jobs?id=eq.${job.id}&organization_id=eq.${job.organization_id}&lease_id=eq.${lease}&channel_id=eq.${job.channel_id}&sha256=eq.${job.sha256}&state=eq.uploading&select=id`,
    {method:"PATCH",body:JSON.stringify({...patch,updated_at:new Date().toISOString()})},
  );
  if (rows.length !== 1 || rows[0].id !== job.id) throw Error("Flux Studio lease lost");
}

function lagosDate(iso: string) {
  return new Date(Date.parse(iso)+60*60*1000).toISOString().slice(0,10);
}

export function assertPublicationWindow(publishAt:string|null, now=Date.now()) {
  if (publishAt && Date.parse(publishAt) <= now + 2*60*1000)
    throw Error("Scheduled time too close or missed; review in YouTube Studio");
}

async function checkPublicationPolicy(job: Job, sendingMedia = false) {
  if (sendingMedia) assertPublicationWindow(job.publish_at);
  if (job.visibility === "private") return;
  if (sendingMedia && lagosDate(job.publish_at ?? job.not_before) < lagosDate(new Date().toISOString())) {
    throw Error("Public release day missed; review manually");
  }
  if (process.env.FLUX_STUDIO_PUBLIC_UPLOAD_ENABLED !== "true") throw Error("Public authorization unavailable");
  const approvals = await supabaseServerRequest<Array<{active:boolean}>>(
    `flux_studio_youtube_public_approvals?organization_id=eq.${job.organization_id}&channel_id=eq.${job.channel_id}&week_start=eq.${job.plan_week}&active=is.true&select=active&limit=2`);
  if (approvals.length !== 1 || approvals[0].active !== true) throw Error("Public authorization unavailable");
}

export function youtubeMetadata(job: Job) {
  return {title:job.title,description:job.description,size:job.size_bytes,tags:job.tags.join(", "),
    visibility: job.publish_at ? "private" : job.visibility,publishAt:job.publish_at,
    madeForKids:false,synthetic:true,confirmed:true};
}

export function matchingReceipt(job: Job,result: Extract<Result,{state:"uploaded"}>) {
  if (!VIDEO.test(result.videoId)) return false;
  if (job.publish_at) {
    const date = Date.parse(job.publish_at);
    return (
      result.privacy==="private" && typeof result.publishAt==="string" && Date.parse(result.publishAt)===date
    ) || (result.privacy==="public" && date<=Date.now() && !result.publishAt);
  }
  return result.privacy === job.visibility && !result.publishAt;
}

async function getPublishingIntegration() {
  const config = youtubeConfig();
  if (config.handle.toLowerCase() !== "@limitlessmindhaven") throw Error("Unexpected channel");
  const rows = await supabaseServerRequest<Integration[]>(
    `organization_integrations?organization_id=eq.${config.orgId}&provider=eq.flux_studio_youtube&status=in.(configured,connected)&select=configuration&limit=2`);
  const integration = rows[0]?.configuration;
  const channel = integration?.channel_id || "";
  if (rows.length !== 1 || integration?.access !== "upload" || integration.upload_authorized !== true ||
      integration.channel_handle?.toLowerCase() !== config.handle.toLowerCase() || !CHANNEL.test(channel)) {
    throw Error("YouTube authorization is unavailable");
  }
  return { config, channel };
}

// Verify Trigger-to-Vercel service auth and production queue reads without a claim.
export async function verifyFluxStudioPublishingPreflight() {
  const { config, channel } = await getPublishingIntegration();
  await supabaseServerRequest<Array<{id:string}>>(
    `flux_studio_youtube_jobs?organization_id=eq.${config.orgId}&channel_id=eq.${channel}&select=id&limit=1`,
    {method:"GET",cache:"no-store"});
  return {state:"preflight_ok" as const};
}

export async function runFluxStudioUpload(exactJobId?: string, dailyRelease=false) {
  const startDate=process.env.FLUX_STUDIO_DAILY_RELEASE_START?.trim() ?? "";
  if (dailyRelease && (exactJobId || process.env.FLUX_STUDIO_PUBLIC_UPLOAD_ENABLED !== "true" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(startDate))) return {state:"disabled" as const};
  if (exactJobId && !UUID.test(exactJobId)) throw Error("Invalid continuation job");
  const { config, channel } = await getPublishingIntegration();
  const lease = randomUUID();
  const claim={p_org_id:config.orgId,p_channel_id:channel,p_lease_id:lease};
  const found = await supabaseServerRequest<Job[]>(dailyRelease ? "rpc/claim_flux_studio_daily_release" : "rpc/claim_flux_studio_youtube_job",{
    method:"POST",body:JSON.stringify(dailyRelease ? {...claim,p_start_date:startDate} :
      {...claim,p_public_enabled:process.env.FLUX_STUDIO_PUBLIC_UPLOAD_ENABLED === "true",p_job_id:exactJobId??null}),
  });
  if (!found.length) return { state:"idle" as const };
  if (found.length !== 1) throw Error("Unexpected job count");
  const job = found[0];
  if (!UUID.test(job.id) || job.organization_id !== config.orgId ||
      (exactJobId && (job.id !== exactJobId || !job.session_ciphertext))) throw Error("Unexpected queue row");
  if (dailyRelease && (job.visibility!=="public" || !job.publish_at ||
      lagosDate(job.publish_at)<startDate || lagosDate(job.publish_at)!==lagosDate(new Date().toISOString())))
    throw Error("Unexpected release plan row");
  const actor = {organizationId:config.orgId,userId:"flux-studio-worker:" + job.id};
  const startBy = Date.now()+115_000;
  let possibleReceipt = Boolean(job.session_ciphertext);
  let lastError = "source_or_session_unavailable";
  try {
    validateJob(job,config.orgId,channel);
    await checkPublicationPolicy(job);
    let result: Result;
    let firstChunk: ArrayBuffer|undefined;
    if (job.session_ciphertext) {
      lastError = "resume_or_receipt_unconfirmed";
      result = await transferUpload(actor,channel,job.session_ciphertext);
    } else {
      firstChunk = await readStorageRange(job,0);
      await checkPublicationPolicy(job,true);
      const session = await beginUpload(actor,channel,youtubeMetadata(job));
      // A session URL is saved before the first byte can be sent. A crash or
      // lost final response can only resume/query this exact session.
      await update(job,lease,{session_ciphertext:session});
      possibleReceipt = true;
      result = {state:"uploading",session,next:0};
    }
    for (let chunks=0; result.state==="uploading"; chunks++) {
      if (chunks >= 32 || Date.now() > startBy) {
        await update(job,lease,{session_ciphertext:result.session,lease_id:null,lease_until:null});
        return {state:"in_progress" as const,jobId:job.id,next:result.next};
      }
      if (process.env.FLUX_STUDIO_AUTOMATIC_WORKER_ENABLED !== "true") throw Error("Worker disabled");
      const offset = result.next;
      // Recheck that nobody canceled or reassigned this job before sending bytes.
      await update(job,lease,{session_ciphertext:result.session});
      const bytes = offset===0 && firstChunk ? firstChunk : await readStorageRange(job,offset);
      firstChunk = undefined;
      await checkPublicationPolicy(job,true);
      lastError = "resume_or_receipt_unconfirmed";
      result = await transferUpload(actor,channel,result.session,offset,bytes);
      if (result.state==="uploading" && result.next<=offset) throw Error("YouTube did not advance");
    }
    lastError = "publication_receipt_unconfirmed";
    if (!matchingReceipt(job,result)) throw Error("Upload receipt did not confirm expected publication policy");
    await update(job,lease,{
      state:"uploaded",youtube_video_id:result.videoId,session_ciphertext:null,
      lease_id:null,lease_until:null,hold_reason:null,
    });
    return {state:"uploaded" as const,jobId:job.id,videoId:result.videoId,privacy:result.privacy,publishAt:result.publishAt??null};
  } catch {
    // Never create a replacement session for an uncertain upload. A held job
    // can only be reconciled in Studio or resumed with its persisted session.
    await update(job,lease,{
      state:"held",lease_id:null,lease_until:null,hold_reason:possibleReceipt?lastError:"source_or_session_unavailable",
    });
    return {state:"held" as const,jobId:job.id};
  }
}

