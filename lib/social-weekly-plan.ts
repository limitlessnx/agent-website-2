import {isRealtySocialBrand} from "@/lib/social-real-estate-policy";
import {realtyBrandReadiness} from "@/lib/social-realty-brand";
import type { SupabaseClient } from "@supabase/supabase-js";
import { tasks } from "@trigger.dev/sdk";
import { DAILY_BRAND, DAILY_ORGANIZATION, carouselOnlyPublishing } from "@/lib/social-daily-policy";
import { researchFluxInstagramNiche } from "@/lib/social-instagram-niche";
import { collectFluxTrendIdeas, fluxWeeklyExperiment } from "@/lib/social-editorial-experiments";
import { socialWeeklyFormatMix } from "@/lib/social-week";
import { generateWeeklySocialPlan } from "@/lib/social-ai";
import type { SocialBrand } from "@/lib/social";

// Saves review-only drafts and queues the verified carousel and narrated Reel pipelines.
// This module never approves, schedules or publishes content.
export async function prepareSocialReviewWeek(supabase: SupabaseClient, organizationId: string, weekStart: string, brandId?: string) {
  let brandQuery = supabase
    .from("social_brands")
    .select("*")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: true }).limit(1);
  if (brandId) brandQuery = brandQuery.eq("id", brandId);
  const { data: brand, error: brandError } = await brandQuery.maybeSingle();

  if (brandError) throw brandError;
  if (!brand) throw new Error("Create a Social Brand before generating content.");
  const realty=isRealtySocialBrand(brand);
  const isFluxknight = !realty && organizationId === DAILY_ORGANIZATION && brand.id === DAILY_BRAND;
  if(realty){const readiness=await realtyBrandReadiness(supabase,brand);if(!readiness.ready)throw Error(readiness.blockers.join(" "));}

  const { data: existingPlan, error: existingPlanError } = await supabase
    .from("social_content_plans")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("brand_id", brand.id)
    .eq("week_start", weekStart)
    .maybeSingle();

  if (existingPlanError) throw existingPlanError;
  if (existingPlan) return { planId: existingPlan.id, existing: true };

  const { data: recentPosts, error: recentError } = await supabase.from("social_posts")
    .select("id,title,format,content,status,published_at").eq("organization_id", organizationId).eq("brand_id", brand.id)
    .order("created_at", { ascending: false }).limit(30);
  if (recentError) throw recentError;
  const { data: metricRows, error: metricError } = recentPosts?.length
    ? await supabase.from("social_post_metrics").select("post_id,platform,captured_at,impressions,reach,views,likes,comments,shares,saves,clicks,conversions,revenue_attributed,metadata")
      .eq("organization_id", organizationId).in("post_id", recentPosts.map((post) => post.id)).order("captured_at", { ascending: false }).limit(250)
    : { data: [], error: null };
  if (metricError) throw metricError;
  const published = new Map((recentPosts || []).filter(post => post.status === "published" && post.published_at).map(post => [post.id, Date.parse(post.published_at)]));
  const evidenceRows = isFluxknight ? (metricRows || []).filter(row => {
    const age = Date.parse(row.captured_at) - (published.get(row.post_id) ?? NaN);
    return row.platform === "instagram" && age >= 48 * 3600000 && age <= 14 * 24 * 3600000 &&
      Number(row.reach || 0) > 0 &&
      !(Array.isArray(row.metadata?.unavailable_metrics) && row.metadata.unavailable_metrics.some((metric: string) => metric === "shares" || metric === "saves"));
  }) : metricRows || [];
  const latestMetrics = [...new Map(evidenceRows.slice().reverse().map(row => [`${row.post_id}:${row.platform}`, row])).values()];
  const carouselOnly = isFluxknight && carouselOnlyPublishing(brand.metadata);
  const formatMix = isFluxknight && !carouselOnly ? socialWeeklyFormatMix(brand.metadata || {}, weekStart) : null;
  // A single image can replace a carousel slot only when the brand opts in.
  const imageCount = isFluxknight && !carouselOnly && brand.metadata?.weekly_single_image_count === 1 ? 1 : 0;
  const queueStatic = imageCount === 1;
  const memory = brand.visual_rules?.learning_memory;
  const trustworthyMemory = latestMetrics.length >= 3 && memory?.status === "ready" && memory?.data_quality?.instagram_scoring === "saves_shares_per_reach";
  const [nicheResearch, trendIdeas] = isFluxknight ? await Promise.all([researchFluxInstagramNiche({supabase,organizationId,handles:brand.metadata?.instagram_niche_handles}),collectFluxTrendIdeas(new Date())]) : [null, []] as const;
  const experiment = isFluxknight ? fluxWeeklyExperiment(weekStart, trustworthyMemory, [...trendIdeas]) : null;
  const planningBrand = { ...brand, visual_rules: { ...brand.visual_rules,
    ...(isFluxknight && !trustworthyMemory ? { learning_memory: { status: "insufficient_data", planner_instruction: "No reliable Instagram engagement evidence. Do not invent or reuse old winners." } } : {}),
    weekly_context: { recent_posts: recentPosts, latest_metrics: latestMetrics,
      ...(nicheResearch ? { instagram_niche_research: nicheResearch } : {}),
      ...(experiment ? { instagram_editorial_experiment: experiment } : {}),
      instruction: "Avoid repeated hooks and angles. Compare Instagram posts within the same format and similar age. Prefer saves and shares per person reached over raw likes. Treat small samples as exploratory; do not infer sales or revenue without tracked attribution." },
    ...(isFluxknight ? { weekly_format_guidance: queueStatic
      ? (formatMix ? "Create exactly three Instagram carousels, one standalone Instagram image (format image), and three narrated Instagram Reels (format reel). Keep the workflow demo as a Reel and keep the approved CTA." : "Create one standalone Instagram image (format image) and make the rest Instagram carousels. Keep the approved CTA.") + " All posts remain in human review. Do not invent results."
      : formatMix
      ? "Create exactly four Instagram carousels and three narrated Instagram Reels (format reel). Make the workflow demo one of the Reels; vary industry coverage across the other formats. All seven retain Leo CTAs and relevant hashtags. Reels need structured illustrative diagrams, readable text and voiceover; use licensed brand background music when available. Never invent results. Human approval is required before scheduling or publishing."
      : "Use Instagram carousels only. Convert any old Reel or image guidance into carousel ideas. The workflow demo can be a step-by-step illustrative walkthrough with no invented results. Save content to review for a separate publishing quality check." } : {}) } } as SocialBrand;
  const { plan, model } = await generateWeeklySocialPlan(planningBrand,{carouselOnly});
  if (isFluxknight) {
    const carousels = plan.posts.filter((post) => post.format === "carousel").length;
    const reels = plan.posts.filter((post) => post.format === "reel").length;
    const images = plan.posts.filter((post) => post.format === "image").length;
    if (images !== imageCount || (formatMix ? (plan.posts.length !== 7 || carousels !== 4 - imageCount || reels !== 3) : carousels !== plan.posts.length - imageCount)) {
      if (queueStatic) throw new Error("Weekly review requires one standalone image in place of a carousel.");
      throw new Error(formatMix ? "Weekly review requires exactly four carousels and three narrated Reels." : "Weekly review batches currently require Instagram carousels.");
    }
    if (plan.posts.some((post) => post.platforms.length !== 1 || post.platforms[0] !== "instagram")) {
      throw new Error("Fluxknight weekly review supports Instagram only.");
    }
  }
  if(realty && (plan.posts.length!==7||plan.posts.some(post=>post.format!=="carousel"||post.platforms.some(platform=>platform!=="instagram")||!post.source_links?.length)))throw Error("Limitless Realty needs seven sourced Instagram carousels.");
  const generatedAt = new Date().toISOString();
  const experimentIndex = experiment ? plan.posts.findIndex(post => post.format === "carousel" || post.format === "image") : -1;

  const { data: savedPlan, error: planError } = await supabase
    .from("social_content_plans")
    .insert({
      organization_id: organizationId,
      brand_id: brand.id,
      week_start: weekStart,
      status: "review",
      strategy: {
        strategy_summary: plan.strategy_summary,
        weekly_objective: plan.weekly_objective,
        audience_angle: plan.audience_angle,
      },
      model,
      generated_at: generatedAt,
      metadata: { source: "flux_social_ai", phase: "3.1", post_count: plan.posts.length, ...(nicheResearch ? { instagram_niche_research: nicheResearch } : {}), ...(experiment ? { instagram_editorial_experiment: experiment } : {}), ...(formatMix ? { format_mix: formatMix } : {}) },
    })
    .select("id")
    .single();

  if (planError) {
    // Another planner may have won the unique brand/week constraint.
    if (planError.code === "23505") return { existing: true };
    throw planError;
  }

  const posts = plan.posts.map((post, index) => ({
    organization_id: organizationId,
    brand_id: brand.id,
    content_plan_id: savedPlan.id,
    title: post.title.trim(),
    caption: post.caption.trim(),
    format: post.format,
    status: "review",
    platforms: post.platforms,
    content: {
      source: "ai_content_brain",
      version: 1,
      hook: post.hook.trim(),
      cta: post.cta.trim(),
      content_pillar: post.content_pillar.trim(),
      objective: post.objective.trim(),
      creative_brief: post.creative_brief.trim(),
      weekly_strategy: plan.strategy_summary,
      weekly_objective: plan.weekly_objective,
      audience_angle: plan.audience_angle,
      planned_index: index + 1,
      week_start: weekStart,
      ...(realty ? {source_links:post.source_links,research_observed_at:post.research_observed_at} : {}),
    },
    media: [],
    metadata: {
      ai_generated: true,
      ...(experiment && index === experimentIndex ? { instagram_editorial_experiment: { id: experiment.id, mode: experiment.mode, variable: experiment.variable, inspiration: experiment.inspiration } } : {}),
      ...(realty ? {requires_human_review:true,popularity_verified:false,generation_mode:"weekly_research"} : {}),
      model,
      generation_phase: "3.1",
      generated_at: generatedAt,
      ...(post.format === "carousel" ? {
        carousel_render_status: "queued",
        carousel_template: "fluxknight-social-carousel-v1",
      } : {}),
      ...(post.format === "image" && queueStatic ? { static_graphic_status: "queued" } : {}),
      ...(post.format === "reel" && formatMix ? { reel_render_status: "queued", reel_audio_verified: false, reel_voice_review_status: "pending" } : {}),
    },
  }));

  const { data: createdPosts, error: postsError } = await supabase.from("social_posts")
    .insert(posts).select("id,format,metadata");
  if (postsError) {
    await supabase.from("social_content_plans").delete().eq("organization_id", organizationId).eq("id", savedPlan.id);
    throw postsError;
  }

  // Media preparation runs in the background and leaves each completed post in
  // Review. A queue failure must never discard the saved weekly plan.
  for (const created of createdPosts || []) {
    if (created.format !== "carousel" && !(created.format === "reel" && formatMix) && !(created.format === "image" && queueStatic)) continue;
    try {
      const options = { idempotencyKey: `weekly-${created.format}:${created.id}` };
      if (created.format === "reel") {
        await tasks.trigger("flux-social-prepare-reel", { organizationId, postId: created.id }, options);
      } else if (created.format === "image") {
        await tasks.trigger("flux-social-render-static-graphic", { organizationId, postId: created.id }, options);
      } else {
        await tasks.trigger("flux-social-render-carousel", { organizationId, postId: created.id }, options);
      }
    } catch (queueError) {
      const message = queueError instanceof Error ? queueError.message : String(queueError);
      const source = created.metadata || {};
      const { error: markError } = await supabase.from("social_posts").update({
        metadata: {
          ...source,
          ...(created.format === "reel" ? { reel_render_status: "failed", reel_render_error: message } : created.format === "image" ? {
            static_graphic_status: "queue_failed", static_graphic_error: message,
          } : {
            carousel_render_status: "queue_failed", carousel_render_error: message,
          }),
        },
      }).eq("organization_id", organizationId).eq("id", created.id);
      if (markError) throw markError;
    }
  }

  return { planId: savedPlan.id, existing: false, postIds: (createdPosts || []).map((post) => post.id) };
}
