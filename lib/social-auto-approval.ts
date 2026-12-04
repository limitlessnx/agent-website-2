import type { SupabaseClient } from "@supabase/supabase-js";
import { DAILY_BRAND, DAILY_ORGANIZATION, SCENE_LED_CAROUSEL_COVER, carouselOnlyPublishing, carouselHookScene, updatedCarouselScene, type DailyPost } from "@/lib/social-daily-policy";
import { getSocialReviewReadiness } from "@/lib/social-review-readiness";

type Candidate = DailyPost & { title: string; caption: string; updated_at: string; };
type Verdict = { ok: true; ids: string[] } | { ok: false; reason: string };
const limit = 400;
const TOKEN = "fluxknight_instagram_quality_v1";
const clean = (value: unknown) => typeof value === "string" ? value.trim() : "";
const active = new Set(["pending", "claimed", "failed", "completed"]);
export const qualityGateEnabled = (metadata: Record<string, unknown>) =>
  (metadata.automatic_approval as { enabled?: boolean } | undefined)?.enabled === true;
export const autoApproved = (metadata: Record<string, unknown>) =>
  (metadata.automatic_approval as { policy?: string } | undefined)?.policy === TOKEN;

export function normalizedCaption(value: string) {
  return value.toLowerCase().normalize("NFKC").replace(/https?:\/\/\S+/g,"").replace(/#[\p{L}\p{N}_]+/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
}

export function automatedPostVerdict(post: Candidate): Verdict {
  const stop = (reason:string): Verdict => ({ok:false,reason});
  if (post.organization_id !== DAILY_ORGANIZATION || post.brand_id !== DAILY_BRAND ||
      !["draft","review","approved"].includes(post.status) || post.published_at ||
      !Array.isArray(post.platforms) || post.platforms.length !== 1 || post.platforms[0] !== "instagram")
    return stop("Outside automatic Instagram scope.");
  const m=post.metadata||{};
  if (m.review_rejection_reason || m.automation_paused === true) return stop("Previously rejected or individually paused.");
  const copy=clean(post.title)+" "+clean(post.caption);
  if (!clean(post.title) || normalizedCaption(clean(post.caption)).length < 30 || post.caption.length > 2200)
    return stop("Caption or headline is incomplete, or exceeds the allowed length.");
  if (/\b(guarantee[ds]?|risk.free|no risk|double your|guaranteed returns|buy followers|follow for follow|free money|earnings claim|limited spots|only \d+ left)\b|\b\d{1,3}\s*%\s*(more|increase|growth|return|conversion|profit)|\[(insert|placeholder|todo|source)\b|<script|as an ai/i.test(copy))
    return stop("Possible unsupported claim, engagement bait, or placeholder.");
  for (const link of copy.matchAll(/https?:\/\/[^\s<>"']+/gi)){
    try { const url=new URL(link[0]); if(url.protocol!=="https:"||!["fluxknight.space","www.fluxknight.space"].includes(url.hostname)||url.username||url.password) return stop("Unexpected public link."); }
    catch { return stop("Unclear link destination."); }
  }
  if (!["image","carousel","reel","video"].includes(post.format)) return stop("Unsupported Instagram media format.");
  const ready=getSocialReviewReadiness(post);
  if (!ready.ready) return stop(ready.reason||"Final media is not ready.");
  const ids = (post.format === "carousel" && Array.isArray(m.carousel_asset_ids) ? m.carousel_asset_ids :
    post.format === "image" ? [m.primary_asset_id] : [m.reel_asset_id]).map(clean);
  if (!ids.length || ids.some(id=>!id) || new Set(ids).size!==ids.length) return stop("Final media IDs are missing or duplicated.");
  return {ok:true,ids};
}

export async function runInstagramQualityGate(db: SupabaseClient, now: Date, dryRun = true) {
  const {data:brand,error}=await db.from("social_brands").select("metadata").eq("organization_id",DAILY_ORGANIZATION).eq("id",DAILY_BRAND).single();
  if(error)throw error;
  const carouselOnly = carouselOnlyPublishing(brand?.metadata);
  if(!dryRun&&!qualityGateEnabled(brand?.metadata||{}))return {dryRun,passed:[],held:[],applied:0};
  const [p,s,r]=await Promise.all([
    db.from("social_posts").select("id,organization_id,brand_id,status,approved_at,published_at,format,platforms,title,caption,content,metadata,created_at,updated_at")
      .eq("organization_id",DAILY_ORGANIZATION).eq("brand_id",DAILY_BRAND).in("status",["draft","review","approved","scheduled","published"])
      .order("created_at",{ascending:false}).limit(limit),
    db.from("social_schedules").select("post_id,status").eq("organization_id",DAILY_ORGANIZATION).in("status",[...active]).limit(2000),
    db.from("social_post_platform_refs").select("post_id").eq("organization_id",DAILY_ORGANIZATION).eq("brand_id",DAILY_BRAND).eq("platform","instagram").limit(2000),
  ]);
  for(const result of [p,s,r]) if(result.error) throw result.error;
  if(p.data?.length===limit||s.data?.length===2000||r.data?.length===2000) throw new Error("Automatic approval requires a complete bounded queue.");
  const protectedIds=new Set([...(s.data||[]).map(x=>x.post_id),...(r.data||[]).map(x=>x.post_id)]);
  const all=(p.data||[]) as Candidate[];
  const known=new Set(all.filter(post=>protectedIds.has(post.id)||["scheduled","published"].includes(post.status)).map(post=>normalizedCaption(clean(post.caption))).filter(Boolean));
  const passed:string[]=[],held:{postId:string;reason:string}[]=[];
  let applied=0;
  for(const post of all.slice().reverse()){
    if(!["draft","review","approved"].includes(post.status)||protectedIds.has(post.id)) continue;
    if(post.platforms?.length!==1||post.platforms[0]!=="instagram") continue;
    const key=normalizedCaption(clean(post.caption));
    if(carouselOnly && post.format !== "carousel") {
      held.push({postId:post.id,reason:"Only carousels are eligible while Reel visuals are on hold."});
      continue;
    }
    const updatedScene = carouselOnly ? updatedCarouselScene(post) : null;
    let verdict: Verdict = carouselOnly && !updatedScene ?
      {ok:false,reason:"This carousel needs the updated scene-led cover."} : automatedPostVerdict(post);
    if(verdict.ok&&known.has(key)) verdict={ok:false,reason:"Duplicate or previously published caption."};
    if(verdict.ok){
      const expected=verdict.ids;
      const {data:assets,error}=await db.from("social_assets").select("id,asset_type,status,mime_type,bucket_id,storage_path,metadata")
        .eq("organization_id",DAILY_ORGANIZATION).eq("brand_id",DAILY_BRAND).eq("post_id",post.id).in("id",expected);
      if(error) throw error;
      const still=post.format==="image"||post.format==="carousel";
      const allowed=post.format==="carousel"?["carousel_slide"]:post.format==="image"?["image","thumbnail"]:["reel","video"];
      if(assets?.length!==expected.length||assets.some(asset=>asset.status!=="ready"||!allowed.includes(asset.asset_type)||
        !String(asset.mime_type||"").startsWith(still?"image/":"video/")||asset.bucket_id!=="flux-social-assets"||
        !String(asset.storage_path||"").startsWith(DAILY_ORGANIZATION+"/"))){
        verdict={ok:false,reason:"The current media set is incomplete or unavailable."};
      } else if(updatedScene && !assets.some(asset => asset.id === expected[0] &&
        asset.metadata?.position === 1 && asset.metadata?.slide_type === "hook" &&
        asset.metadata?.cover_design === SCENE_LED_CAROUSEL_COVER &&
        carouselHookScene(asset.metadata?.generated_from?.hookScene) === updatedScene)){
        verdict={ok:false,reason:"The active cover does not match the updated scene-led render."};
      } else {
        const links=await Promise.all(assets.map(asset=>db.storage.from(asset.bucket_id).createSignedUrl(asset.storage_path,60)));
        if(links.some(link=>link.error||!link.data?.signedUrl)) verdict={ok:false,reason:"A final media asset cannot be opened."};
      }
    }
    if(verdict.ok){known.add(key);passed.push(post.id);}
    else held.push({postId:post.id,reason:verdict.reason});
    if(dryRun||applied>=12)continue;
    const previous=post.metadata?.automatic_approval as Record<string,unknown>|undefined;
    const result=verdict.ok?"passed":"held";
    if(previous?.result===result && (verdict.ok ? post.status==="approved" : previous?.reason===verdict.reason))continue;
    const timestamp=now.toISOString();
    const change={metadata:{...post.metadata,automatic_approval:{policy:TOKEN,result,reason:verdict.ok?null:verdict.reason,checked_at:timestamp, previous_approved_at:post.approved_at, method:post.status==="approved"?"existing_approval":"automatic"}},
      ...(verdict.ok ? {status:"approved",approved_at:timestamp} : {})};
    const write=await db.from("social_posts").update(change)
      .eq("organization_id",DAILY_ORGANIZATION).eq("brand_id",DAILY_BRAND).eq("id",post.id).eq("status",post.status).eq("updated_at",post.updated_at).select("id").maybeSingle();
    if(write.error)throw write.error;
    if(write.data)applied++;
  }
  return {dryRun,passed,held,applied};
}
