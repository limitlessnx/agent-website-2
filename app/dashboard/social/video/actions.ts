"use server";

import { revalidatePath } from "next/cache";
import { tasks } from "@trigger.dev/sdk";
import { generateReelPlanForPost } from "@/lib/social-video-plan";
import { isMusicOnlyPilotPost } from "@/lib/social-reel-music-only";
import { getLicensedReelMusic } from "@/lib/social-reel-audio";
import { requireTenant } from "@/lib/tenant";

export async function generateReelPlanAction(formData: FormData) {
  await requireTenant();
  const postId = String(formData.get("post_id") || "").trim();
  if (!postId) throw new Error("Post ID is missing.");

  await generateReelPlanForPost(postId);
  revalidatePath("/dashboard/social/posts");
  revalidatePath("/dashboard/social/review");
}

export async function renderReelAction(formData: FormData) {
  const postId = String(formData.get("post_id") || "").trim();
  if (!postId) throw new Error("Post ID is missing.");

  const { supabase, organizationId } = await requireTenant();
  const { data: post, error } = await supabase
    .from("social_posts")
    .select("id,organization_id,brand_id,format,status,metadata")
    .eq("organization_id", organizationId)
    .eq("id", postId)
    .single();
  if (error) throw error;
  if (!["reel", "video"].includes(post.format)) throw new Error("Only Reel/video posts can be rendered.");
  if (!["draft", "review", "approved"].includes(post.status)) throw new Error("Scheduled or published Reels cannot be regenerated.");

  const musicOnlyAssetId = String(formData.get("music_only_asset_id") || "").trim();
  if (musicOnlyAssetId) {
    if (!isMusicOnlyPilotPost(post)) throw new Error("Only the six unapproved Fluxknight pilot Reels support music-only rendering.");
    await getLicensedReelMusic(supabase,organizationId,post.brand_id,musicOnlyAssetId);
  }
  const metadata = (post.metadata || {}) as Record<string, unknown>;
  if (!metadata.reel_plan) throw new Error("Generate the Reel storyboard before rendering.");

  const { error: queueError } = await supabase
    .from("social_posts")
    .update({
      status: "review",
      approved_at: null,
      metadata: {
        ...metadata,
        reel_render_status: "queued",
        reel_render_error: null,
        reel_audio_verified: false,
        reel_voice_review_status: "pending",
      },
    })
    .eq("organization_id", organizationId)
    .eq("id", postId).eq("status",post.status);
  if (queueError) throw queueError;

  // Update the draft state BEFORE triggering. Do not perform a second metadata
  // write that might overwrite a faster render worker's completed result.
  try {
    await tasks.trigger("flux-social-render-reel", { organizationId, postId, ...(musicOnlyAssetId ? {musicOnlyAssetId} : {}) });
  } catch {
    await supabase.from("social_posts").update({ metadata: {
      ...metadata, reel_render_status: "failed", reel_render_error: "The render could not be queued. Please try again.",
      reel_audio_verified: false, reel_voice_review_status: "pending",
    } }).eq("organization_id", organizationId).eq("id", postId).eq("status", "review");
    throw new Error("The Reel could not be queued. Please try again.");
  }

  revalidatePath("/dashboard/social/posts");
  revalidatePath("/dashboard/social/review");
  revalidatePath("/dashboard/social/assets");
}
