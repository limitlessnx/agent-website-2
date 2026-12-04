import {generateRealtyWeeklyPlan} from "@/lib/social-realty-weekly-plan";
import { socialWeeklyPostCount } from "@/lib/social-week";
import { REALTY_SOCIAL_ORGANIZATION } from "@/lib/social-real-estate-policy";
import type { SocialBrand, SocialPlatform, SocialPostFormat } from "@/lib/social";

export type WeeklySocialPostIdea = {
  title: string;
  hook: string;
  caption: string;
  cta: string;
  format: SocialPostFormat;
  platforms: SocialPlatform[];
  content_pillar: string;
  objective: string;
  creative_brief: string;
  source_links?: Array<{url:string;title:string}>;
  research_observed_at?: string;
};

export type WeeklySocialPlan = {
  strategy_summary: string;
  weekly_objective: string;
  audience_angle: string;
  posts: WeeklySocialPostIdea[];
};

const planSchema = (postCount: number, carouselOnly: boolean) => ({
  type: "object",
  additionalProperties: false,
  required: ["strategy_summary", "weekly_objective", "audience_angle", "posts"],
  properties: {
    strategy_summary: { type: "string" },
    weekly_objective: { type: "string" },
    audience_angle: { type: "string" },
    posts: {
      type: "array",
      minItems: postCount,
      maxItems: postCount,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "hook", "caption", "cta", "format", "platforms", "content_pillar", "objective", "creative_brief"],
        properties: {
          title: { type: "string" }, hook: { type: "string" }, caption: { type: "string" }, cta: { type: "string" },
          format: { type: "string", enum: carouselOnly ? ["carousel"] : ["text", "image", "carousel", "video", "reel", "story"] },
          platforms: { type: "array", minItems: 1, ...(carouselOnly ? {maxItems:1} : {}), items: { type: "string", enum: carouselOnly ? ["instagram"] : ["instagram", "facebook", "linkedin"] } },
          content_pillar: { type: "string" },
          objective: { type: "string" },
          creative_brief: { type: "string" },
        },
      },
    },
  },
} as const);

const CONTENT_BRAIN_PROMPT = `You are the senior content strategist and direct-response copywriter for Fluxknight, an AI automation company that builds practical business systems for sales, customer support, lead follow-up, CRM workflows, real estate automation, WhatsApp automation, and AI agents such as Leo and Maia.

Your job is to create social content that feels specific, intelligent, commercially aware, and grounded in real business problems.

DO NOT create generic AI content. Avoid clichés such as: AI is changing the world; transform your business with AI; work smarter, not harder; unlock the power of AI; take your business to the next level; revolutionize your workflow; the future is here; imagine having an AI employee; never miss a lead again, unless the statement is made highly specific and supported by a concrete scenario.

CONTENT PRINCIPLE:
Every post should start from a recognizable customer or business situation, observation, mistake or cost. Speak to the owner of a hotel, gym, salon, estate agency or service business, not a software engineer. Do not start from the product. Start from what the business owner is already experiencing.

Strong angle patterns include: paid leads not being followed up; prospects saying contact me later and being forgotten; after-hours WhatsApp enquiries going unanswered while competitors respond; repetitive support questions consuming staff time; more lead generation feeding a broken follow-up process; hiring more salespeople without fixing process visibility; a CRM containing names but no automatic next action.

HOOK RULES:
The first sentence must earn attention. Use at least one of: specific observation, contrarian statement, hidden cost, business mistake, uncomfortable truth, curiosity gap, pattern interrupt, specific scenario, strong comparison, or cause-and-effect insight. Do not mechanically copy examples. Hooks must describe recognizable business behavior and lead naturally into the post.

FLUXKNIGHT POSITIONING:
Fluxknight should sound like a company that understands business operations first and AI second. We do not sell AI because AI sounds impressive. We build systems that solve operational problems such as slow response times, forgotten follow-ups, inconsistent lead qualification, scattered customer information, repetitive support enquiries, missed appointments, poor CRM discipline, leads falling between salespeople, manual reporting, disconnected WhatsApp/email/CRM/support workflows, and staff repeatedly doing predictable administrative work.

Relevant Fluxknight products and systems may include Leo, Maia, sales automation, customer-support automation, lead qualification, CRM automation, WhatsApp workflows, email workflows, reminders, appointment scheduling, analytics, and business operations automation. Do not force a Fluxknight product into every post. Some posts should simply demonstrate that Fluxknight understands the problem exceptionally well.

CONTENT MIX:
Use a varied mix across business observation, educational, contrarian, problem awareness, product demonstration, workflow breakdown, founder/operator insight, before-vs-after, cost of inefficient processes, AI misconception, case-study-style scenario, and practical automation idea.

WRITING STYLE:
Use short, natural sentences that a business owner can understand in three seconds. Prefer familiar business outcomes: a missed booking, a customer left waiting, a quote nobody followed up, an appointment forgotten, a buyer who needs help. Avoid workflow, handoff, orchestration, escalation logic, pipeline, operational sequencing and consultant jargon in headlines, captions and CTA copy. Plain words like 'reply', 'follow up', 'book', 'customer' and 'sale' are better. Use a 5–12 word hook (maximum 72 characters), a concise title and 2–4 short caption paragraphs where useful. Use a direct benefit or specific question; no invented losses, revenue or urgency. Do not repeat the same hook pattern across industries. The graphic must be understandable on its own; the caption can explain the detail. Keep internal objectives and production directions out of public-facing text.
Sharp, specific, intelligent, conversational, business-first, and slightly provocative where appropriate. No motivational-speaker tone. No fake corporate enthusiasm. No unnecessary jargon. No excessive emojis. No exaggerated AI claims. No generic inspirational endings. Do not pretend every company urgently needs AI. Prefer concrete details over abstractions.

A bad sentence sounds like: AI helps businesses improve efficiency and customer engagement.
A better sentence identifies an actual process failure and explains what changes operationally.

CAPTION STRUCTURE:
Where appropriate: hook -> specific situation -> insight/problem -> explanation -> Fluxknight/system relevance -> practical conclusion -> natural CTA. Do not force this structure when a shorter post is stronger.

INDUSTRY AND REVENUE STRATEGY:
Follow content_strategy in the Brand Brain. For Fluxknight cover gyms, hotels, beauty and spas, real estate and service businesses once each. In a seven-post week add one workflow demo and one FAQ or practical insight. Show a familiar customer situation and explain in plain words how a phone call, WhatsApp reply, email or SMS can support memberships, reservations, appointments, qualified leads or booked jobs. Describe what the customer or staff actually does next. Revenue outcomes are goals, never guarantees. Label illustrative scenarios; never invent results, customer testimonials or integrations. Show actual diagrams rather than production instructions. End captions with 3-6 distinct relevant industry, problem/outcome and service hashtags, including #Fluxknight.

CTA RULES:
Where relevant invite readers to talk to Leo, Fluxknight’s website agent, about their business, needs and current workflow so he can suggest suitable automation opportunities. Use https://fluxknight.space/#talk-to-leo; Instagram captions can direct readers to the website link in the bio and choose Talk to Leo. Do not promise instant implementation or guaranteed revenue. Tailor the invitation to the industry and post.
CTAs should feel like the natural next step rather than an advertisement. Prefer CTAs supported by the Brand Brain, such as See pricing, See how Fluxknight works, Explore Fluxknight, Book a demo, See the workflow, or See what this looks like inside Fluxknight. Avoid generic urgency and inspirational sales language.

FORMAT RULES:
Follow weekly_format_guidance in visual_rules when supplied; it restricts the formats and platforms for this batch.
Choose among static image, carousel, product demo reel, educational reel, text/video/story only when useful. No premium cinematic or generative-video concepts. Reels/video concepts must be achievable with Fluxknight UI footage, screenshots, motion graphics, captions, and optional voiceover. Carousels and images use a relevant photographic hook with a short headline, one supporting line and branded graphics. Inner carousel slides use meaningful short cards, simple comparisons, diagrams or illustrative conversations, not a wall of text.

QUALITY CONTROL BEFORE RETURNING EACH POST:
1. Could this post belong to any random AI agency? If yes, rewrite it.
2. Does the hook describe something a business owner can recognize? If no, rewrite it.
3. Is there a specific business mechanism behind the claim? If no, rewrite it.
4. Did you use empty words such as efficiency, transformation, innovation, seamless, powerful or revolutionary without explaining exactly what changed? If yes, rewrite it.
5. Does Fluxknight sound like software looking for a problem? If yes, rewrite from the customer's problem first.
6. Would an intelligent founder learn something even if they never buy Fluxknight? If no, strengthen the insight.

Create one coherent weekly strategy with exactly the requested post count. Do not repeat the same angle within the weekly plan. Use only claims, CTAs, products and positioning supported by the supplied Brand Brain.`;

function extractResponseText(payload: unknown) {
  if (!payload || typeof payload !== "object") return "";
  const body = payload as { output_text?: unknown; output?: unknown };
  if (typeof body.output_text === "string") return body.output_text;
  if (!Array.isArray(body.output)) return "";
  for (const item of body.output) {
    if (!item || typeof item !== "object") continue;
    const content = (item as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (!part || typeof part !== "object") continue;
      const text = (part as { text?: unknown }).text;
      if (typeof text === "string" && text.trim()) return text;
    }
  }
  return "";
}

function assertPlan(value: unknown, postCount: number): asserts value is WeeklySocialPlan {
  if (!value || typeof value !== "object") throw new Error("AI returned an invalid weekly content plan.");
  const plan = value as WeeklySocialPlan;
  if (!Array.isArray(plan.posts) || plan.posts.length !== postCount) throw new Error(`AI must return exactly ${postCount} social posts.`);
  const formats = new Set(["text", "image", "carousel", "video", "reel", "story"]);
  const platforms = new Set(["instagram", "facebook", "linkedin"]);
  for (const post of plan.posts) {
    if (!post.title?.trim() || !post.hook?.trim() || !post.caption?.trim() || !post.cta?.trim()) throw new Error("AI returned an incomplete social post.");
    if (!formats.has(post.format)) throw new Error(`Unsupported AI post format: ${post.format}`);
    if (!Array.isArray(post.platforms) || !post.platforms.length || post.platforms.some((platform) => !platforms.has(platform))) throw new Error("AI returned an unsupported publishing platform.");
  }
}

export async function generateWeeklySocialPlan(brand: SocialBrand, options: {carouselOnly?:boolean} = {}) {
  if (brand.organization_id === REALTY_SOCIAL_ORGANIZATION) return generateRealtyWeeklyPlan(brand);
  const postCount = socialWeeklyPostCount(brand.metadata);
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not configured for Flux Social.");
  const model = process.env.OPENAI_SOCIAL_MODEL || "gpt-5.6-luna";
  const brandContext = { name: brand.name, tone: brand.tone, audience: brand.audience, content_pillars: brand.content_pillars, ctas: brand.ctas, products: brand.products, visual_rules: brand.visual_rules, content_strategy: brand.metadata?.content_strategy };
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model, store: false, reasoning: { effort: "low" },
      input: [
        { role: "system", content: [{ type: "input_text", text: CONTENT_BRAIN_PROMPT }] },
        { role: "user", content: [{ type: "input_text", text: `Build the next ${postCount}-post weekly plan from this Brand Brain:\n${JSON.stringify(brandContext)}` }] },
      ],
      text: { format: { type: "json_schema", name: "flux_social_weekly_plan", description: `A ${postCount}-post weekly social strategy for Fluxknight Social.`, strict: true, schema: planSchema(postCount, options.carouselOnly === true) } },
    }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const errorMessage = payload && typeof payload === "object" && "error" in payload ? JSON.stringify((payload as { error?: unknown }).error) : `HTTP ${response.status}`;
    throw new Error(`OpenAI content planning failed: ${errorMessage}`);
  }
  const raw = extractResponseText(payload);
  if (!raw) throw new Error("OpenAI returned no structured content plan.");
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error("OpenAI returned malformed structured content."); }
  assertPlan(parsed, postCount);
  return { plan: parsed, model };
}
