import type { SupabaseClient } from "@supabase/supabase-js";
import { metaConfigFromIntegration } from "@/lib/social-meta-analytics";

const PUBLIC_GUIDANCE = "https://about.fb.com/news/2024/10/best-practices-education-hub-creators-instagram/";
const STARTER_ACCOUNTS = ["hubspot", "manychat"];
const MAX_AGE_DAYS = 45;
type PublicMedia = { media_type?: string; permalink?: string; timestamp?: string; caption?: string; like_count?: number; comments_count?: number };

function captionShape(caption: string) {
  const opening = caption.trim().split(/[\n.!?]/, 1)[0];
  if (/^\s*\d+\b/.test(opening)) return "number-led";
  if (/^\s*(how|why|what|when|where|who|which|can|do|did|is|are)\b/i.test(opening)) return "question-led";
  return "statement-led";
}

export function summarizePublicInstagramPosts(media: PublicMedia[], now: Date) {
  return media.flatMap(post => {
    const format = post.media_type === "CAROUSEL_ALBUM" ? "carousel" : post.media_type === "IMAGE" ? "image" : null;
    const date = Date.parse(post.timestamp || "");
    const age = (now.getTime() - date) / 86_400_000;
    if (!format || !(age >= 2 && age <= MAX_AGE_DAYS) || !/^https:\/\/(www\.)?instagram\.com\/p\/[\w-]+\/?$/.test(post.permalink || "")) return [];
    const caption = typeof post.caption === "string" ? post.caption.slice(0, 1200) : "";
    const topic = /whatsapp|messag|chatbot/i.test(caption) ? "customer messaging"
      : /lead|follow.up|sales|crm/i.test(caption) ? "lead follow-up and sales"
      : /book|appointment|reserv/i.test(caption) ? "bookings"
      : /automat|customer experience|customer service/i.test(caption) ? "automation and service" : null;
    if (!topic) return [];
    const publicCount = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
    return [{ permalink: post.permalink, published_at: new Date(date).toISOString(), format, topic,
      caption_opening_shape: captionShape(caption), caption_word_count: caption.trim().split(/\s+/).filter(Boolean).length,
      public_likes: publicCount(post.like_count), public_comments: publicCount(post.comments_count) }];
  });
}

export async function researchFluxInstagramNiche(input: { supabase: SupabaseClient; organizationId: string; handles?: unknown; request?: typeof fetch; now?: Date }) {
  const now = input.now || new Date();
  const configured = Array.isArray(input.handles) ? input.handles : STARTER_ACCOUNTS;
  const handles = [...new Set(configured.filter((name): name is string => typeof name === "string" && /^[a-zA-Z0-9_.]{1,30}$/.test(name)).map(name => name.toLowerCase()))].slice(0, 3);
  const guidance = { source: PUBLIC_GUIDANCE, note: "Use platform guidance to form experiments, not as a reach prediction." };
  const note = "Public caption structure and visible likes or comments are ideas only. Do not claim competitors' reach, views, saves, shares, conversion, visual layout, or causation. Never copy wording, artwork or branding. For an original carousel or image in a relevant format and topic, test one idea against our own reach and saves plus shares per reach.";
  try {
    const config = await metaConfigFromIntegration(input.supabase, input.organizationId);
    if (!config.instagramBusinessAccountId || !/^\d+$/.test(config.instagramBusinessAccountId) || !/^v\d+\.\d+$/.test(config.apiVersion)) throw new Error("Business Discovery unavailable");
    const results = await Promise.allSettled(handles.map(async (handle) => {
      const url = new URL("https://graph.facebook.com/" + config.apiVersion + "/" + config.instagramBusinessAccountId);
      url.searchParams.set("fields", `business_discovery.username(${handle}){media.limit(8){media_type,permalink,timestamp,caption,like_count,comments_count}}`);
      const response = await (input.request || fetch)(url, { headers: { Authorization: "Bearer " + config.accessToken, accept: "application/json" }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3500) });
      if (!response.ok) throw new Error("Business Discovery request failed");
      const data = (await response.json())?.business_discovery?.media?.data;
      return Array.isArray(data) ? summarizePublicInstagramPosts(data, now).slice(0, 4) : [];
    }));
    const examples = results.flatMap(result => result.status === "fulfilled" ? result.value : []);
    return { status: examples.length ? "examples_available" : "no_examples", observed_at: now.toISOString(), guidance, note, examples };
  } catch {
    return { status: "unavailable", observed_at: now.toISOString(), guidance, note, examples: [] };
  }
}
