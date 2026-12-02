import type { ReelPlan } from "@/lib/social-video-plan";
export const MUSIC_ONLY_REEL_ORG = "15046426-e520-438b-8694-7662a6986efb";
export const MUSIC_ONLY_REEL_BRAND = "a330b65a-d5b2-45f3-b211-451616f2fa8d";
const PILOT = new Set([
  "2177a4ba-3c1e-4fc5-8fd2-ab2f4c08f8a2", "7835aa84-8ded-4754-9cd4-d938d716b77d",
  "47dc8706-658c-491b-9be3-a8c1686f221f", "a1ce9930-1f07-4e18-86f2-765d1ac5258b",
  "467630e4-5850-4627-b131-965a6cde8bae", "a2114e87-c17d-4c51-982f-3834fd139b62",
]);
export function isMusicOnlyPilotPost(input: { id: string; organization_id: string; brand_id: string; status: string; format: string }) {
  return input.organization_id === MUSIC_ONLY_REEL_ORG && input.brand_id === MUSIC_ONLY_REEL_BRAND &&
    PILOT.has(input.id) && input.format === "reel" && ["draft","review"].includes(input.status);
}
export function musicOnlyTimeline(plan: ReelPlan) {
  const duration = plan.scenes.reduce((sum, scene) => {
    if (!Number.isFinite(scene.duration_seconds) || scene.duration_seconds < 1 || scene.duration_seconds > 24)
      throw new Error("The music-only storyboard contains an invalid scene duration.");
    return sum + scene.duration_seconds;
  }, 0);
  if (duration < 5 || duration > 90) throw new Error("Music-only storyboard must be between five and 90 seconds.");
  return {plan, clips: [] as [], totalDurationSeconds: duration};
}
