import { task } from "@trigger.dev/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { DAILY_BRAND, DAILY_ORGANIZATION } from "@/lib/social-daily-policy";
import { WIDTH, HEIGHT, STATIC_GRAPHIC_STYLE, generateStaticGraphicCopy, renderSlide } from "@/lib/social-carousel-core";

const BUCKET = "flux-social-assets";

export const fluxSocialRenderStaticGraphic = task({
  id: "flux-social-render-static-graphic",
  maxDuration: 240,
  retry: { maxAttempts: 1 },
  run: async ({ organizationId, postId }: { organizationId: string; postId: string }) => {
    if (organizationId !== DAILY_ORGANIZATION) throw new Error("Automatic static graphics are scoped to Fluxknight.");
    const supabase = createAdminClient();
    const currentPost = () => supabase.from("social_posts").select("id,format,status,title,caption,content,metadata,updated_at")
      .eq("organization_id", organizationId).eq("brand_id", DAILY_BRAND).eq("id", postId);
    const { data: post, error: readError } = await currentPost().single();
    if (readError) throw readError;
    const content = (post.content || {}) as Record<string, unknown>;
    const metadata = (post.metadata || {}) as Record<string, unknown>;
    if (post.format !== "image" || post.status !== "review" || content.source !== "ai_content_brain" ||
        metadata.static_graphic_status !== "queued" || metadata.primary_asset_id ||
        (Array.isArray(metadata.media_assets) && metadata.media_assets.length)) {
      return { skipped: true };
    }
    const editReview = (next: Record<string, unknown>) => supabase.from("social_posts").update({ metadata: next })
      .eq("organization_id", organizationId).eq("brand_id", DAILY_BRAND).eq("id", postId)
      .eq("status", "review").eq("updated_at", post.updated_at).select("id").maybeSingle();
    let path: string | null = null;
    let assetId: string | null = null;
    try {
      const { data: brand, error: brandError } = await supabase.from("social_brands").select("name")
        .eq("organization_id", organizationId).eq("id", DAILY_BRAND).single();
      if (brandError) throw brandError;
      const { data: logoRef, error: logoRefError } = await supabase.from("social_brand_assets").select("social_asset_id")
        .eq("organization_id", organizationId).eq("brand_id", DAILY_BRAND).eq("asset_role", "logo_primary")
        .eq("is_active", true).order("created_at", { ascending: true }).limit(1).maybeSingle();
      if (logoRefError) throw logoRefError;
      let logoUrl: string | null = null;
      if (logoRef?.social_asset_id) {
        const { data: logo, error: logoError } = await supabase.from("social_assets").select("storage_path")
          .eq("organization_id", organizationId).eq("brand_id", DAILY_BRAND).eq("id", logoRef.social_asset_id)
          .eq("bucket_id", BUCKET).eq("status", "ready").single();
        if (logoError) throw logoError;
        if (!String(logo.storage_path || "").startsWith(organizationId + "/")) throw Error("Invalid Fluxknight logo location.");
        const { data: signed, error: signError } = await supabase.storage.from(BUCKET).createSignedUrl(logo.storage_path, 3600);
        if (signError) throw signError;
        logoUrl = signed.signedUrl;
      }
      const pillar = String(content.content_pillar || "Business insights");
      const hook = String(content.hook || post.title || "");
      const slide = await generateStaticGraphicCopy({ title: post.title || "", hook, caption: post.caption || "",
        pillar, cta: String(content.cta || ""), realty: false });
      const response = await renderSlide({ brandName: brand.name, logoUrl, slide, index: 1, total: 1, pillar, standalone: true });
      const bytes = new Uint8Array(await response.arrayBuffer());
      const candidate = organizationId + "/" + postId + "/" + crypto.randomUUID() + "-standalone.png";
      const { error: uploadError } = await supabase.storage.from(BUCKET).upload(candidate, bytes, { contentType: "image/png", upsert: false });
      if (uploadError) throw uploadError;
      path = candidate;
      const { data: asset, error: assetError } = await supabase.from("social_assets").insert({
        organization_id: organizationId, brand_id: DAILY_BRAND, post_id: postId, asset_type: "image",
        source: "system", status: "ready", bucket_id: BUCKET, storage_path: candidate,
        mime_type: "image/png", size_bytes: bytes.byteLength, width: WIDTH, height: HEIGHT,
        metadata: { renderer: "next-image-response-v1", template: STATIC_GRAPHIC_STYLE,
          generated_from: { hook, pillar, ...slide }, storage_policy: "supabase-only" },
      }).select("id").single();
      if (assetError) throw assetError;
      assetId = asset.id;
      const { data: saved, error: saveError } = await editReview({ ...metadata, media_assets: [asset.id],
        primary_asset_id: asset.id, static_graphic_template: STATIC_GRAPHIC_STYLE,
        static_graphic_status: "ready", static_graphic_error: null });
      if (saveError) throw saveError;
      if (!saved) throw new Error("Post changed during rendering; original media preserved.");
      return { assetId };
    } catch (error) {
      // An uncertain attachment write must not delete a graphic the post now uses.
      const { data: latest, error: latestError } = await currentPost().maybeSingle();
      if (!latestError && assetId && latest?.metadata?.primary_asset_id === assetId) return { assetId };
      if (!latestError && (!assetId || latest?.metadata?.primary_asset_id !== assetId)) {
        if (assetId) await supabase.from("social_assets").delete().eq("organization_id", organizationId)
          .eq("brand_id", DAILY_BRAND).eq("post_id", postId).eq("id", assetId);
        if (path) await supabase.storage.from(BUCKET).remove([path]);
      }
      await editReview({ ...metadata, static_graphic_status: "failed", static_graphic_error: "Could not render the image. Use Generate Graphic to retry." });
      throw error;
    }
  },
});
