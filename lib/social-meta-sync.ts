import type { SupabaseClient } from "@supabase/supabase-js";
import { DAILY_BRAND, DAILY_ORGANIZATION } from "@/lib/social-daily-policy";
import { collectMetaAnalytics, metaConfigFromIntegration } from "@/lib/social-meta-analytics";
import { ingestSocialMetricBatch } from "@/lib/social-metric-ingestion";
import { buildSocialLearningSnapshot } from "@/lib/social-learning";

export async function runMetaAnalyticsSync(input: {
  supabase: SupabaseClient;
  organizationId: string;
  brandId: string;
}) {
  const config = await metaConfigFromIntegration(
    input.supabase,
    input.organizationId,
  );

  const strictInstagram = input.organizationId === DAILY_ORGANIZATION && input.brandId === DAILY_BRAND;
  const collected = await collectMetaAnalytics({
    supabase: input.supabase,
    organizationId: input.organizationId,
    brandId: input.brandId,
    config,
    strictInstagram,
  });

  const ingestion = await ingestSocialMetricBatch({
    supabase: input.supabase,
    organizationId: input.organizationId,
    brandId: input.brandId,
    provider: "meta",
    postSamples: collected.postSamples,
    accountSamples: collected.accountSamples,
    metadata: {
      source: "meta_graph_api",
      captured_at: collected.capturedAt,
      api_version: config.apiVersion,
      ...(strictInstagram ? { instagram_posts_without_exposure: collected.skippedInstagramPosts } : {}),
    },
  });

  let learning: unknown = null;
  if (ingestion.status === "succeeded" || ingestion.status === "partial") {
    learning = await buildSocialLearningSnapshot({
      supabase: input.supabase,
      organizationId: input.organizationId,
      brandId: input.brandId,
    });
  }

  return {
    ingestion,
    learning,
    collected: {
      capturedAt: collected.capturedAt,
      postSamples: collected.postSamples.length,
      accountSamples: collected.accountSamples.length,
      ...(strictInstagram ? { instagramPostsWithoutExposure: collected.skippedInstagramPosts } : {}),
    },
  };
}
