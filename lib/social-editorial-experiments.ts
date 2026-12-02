const FEED = "https://trends.google.com/trending/rss?geo=NG";
const PUBLIC_SOURCE = "https://trends.google.com/trending?geo=NG";
export type TrendIdea = { topic: string; source: string; observed_at: string; expires_at: string; angle: string; kind: "search_trend" | "seasonal" };
const day = 86400000;

// Public feeds provide source facts, not authoring directions. Match bounded
// patterns and pass only our own controlled topics and creative angles.
export function parseFluxTrendFeed(xml: string, now: Date): TrendIdea[] {
  if (xml.length > 400_000 || /<!ENTITY|<!DOCTYPE/i.test(xml)) return [];
  const ideas: TrendIdea[] = [];
  for (const match of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const title = match[1].match(/<title>([^<>]{1,140})<\/title>/i)?.[1] || "";
    const pubDate = match[1].match(/<pubDate>([^<>]{1,90})<\/pubDate>/i)?.[1] || "";
    const time = Date.parse(pubDate);
    if (!Number.isFinite(time) || now.getTime() < time || now.getTime() - time > 2 * day ||
        /death|killed|war|shoot|violence|attack|abuse|fraud|election|protest|disaster|bet|lottery|crash/i.test(title)) continue;
    const idea = /\b(gta\s*(5|6|v|vi)|grand theft auto)\b/i.test(title) ?
      { topic: "gaming side quests", angle: "Make an original side-quest joke about a forgotten customer follow-up. No game name, characters, assets, or copied imagery in the post." } :
      /\b(black friday|cyber monday|holiday shopping)\b/i.test(title) ?
      { topic: "shopping rush", angle: "Show a staff member juggling customer questions and a booking or quote slipping past." } :
      /\b(whatsapp business|customer service|small business|online booking)\b/i.test(title) ?
      { topic: "small business customer service", angle: "Show the customer-side impact of fast replies, reliable bookings, or following up." } : null;
    if (!idea || ideas.some(previous => previous.topic === idea.topic)) continue;
    ideas.push({ ...idea, source: PUBLIC_SOURCE, kind: "search_trend", observed_at: new Date(time).toISOString(), expires_at: new Date(time + 2 * day).toISOString() });
    if (ideas.length >= 2) break;
  }
  return ideas;
}

export function seasonalFluxIdea(now: Date): TrendIdea | null {
  const y = now.getUTCFullYear(), m = now.getUTCMonth(), d = now.getUTCDate();
  const idea = m === 11 || (m === 10 && d >= 22)
    ? { topic: "year-end booking rush", angle: "Show a relatable pile-up of enquiries before the holidays; give a useful booking or follow-up tip.", expires: Date.UTC(y + 1, 0, 1) }
    : m === 0 && d <= 15
      ? { topic: "new-year reset", angle: "Turn a backlog of unanswered enquiries into an original one-week cleanup checklist.", expires: Date.UTC(y, 0, 16) }
      : null;
  return idea ? { topic: idea.topic, angle: idea.angle, kind: "seasonal", source: "seasonal-calendar:NG",
    observed_at: now.toISOString(), expires_at: new Date(idea.expires).toISOString() } : null;
}

export async function collectFluxTrendIdeas(now: Date, request: typeof fetch = fetch) {
  let ideas: TrendIdea[] = [];
  try {
    const response = await request(FEED, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3000) });
    if (response.ok) ideas = parseFluxTrendFeed(await response.text(), now);
  } catch { /* No paid fallback and no impact on weekly generation. */ }
  const seasonal = seasonalFluxIdea(now);
  return seasonal ? [...ideas, seasonal] : ideas;
}

const ROTATION = ["hook", "cover_visual", "caption", "hashtags"] as const;
export function fluxWeeklyExperiment(weekStart: string, reliable: boolean, ideas: TrendIdea[]) {
  const date = Date.parse(weekStart + "T00:00:00.000Z");
  const slot = Number.isFinite(date) ? Math.floor(date / (7 * day)) : 0;
  const variable = ROTATION[((slot % ROTATION.length) + ROTATION.length) % ROTATION.length];
  const inspiration = variable === "hook" || variable === "cover_visual" ? ideas[0] ?? null : null;
  return {
    id: "flux-instagram:" + weekStart + ":" + variable, mode: reliable ? "exploit_with_experiment" : "explore",
    variable, inspiration,
    instruction: "Use exactly one trackable experiment on the first eligible carousel or single image in the batch. Vary only the named variable compared with a similar Fluxknight post. Keep other creative choices and cadence broadly stable. Use inspiration only if it still fits the business audience and is subject to its expiration. Do not mention a trend was viral, disclose internal notes, or change posting rules. Use recent successful themes as a baseline when there is reliable evidence.",
  };
}
