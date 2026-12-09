import { PROPERTY_VIDEO_TYPE, validatePropertyVideo } from "@/lib/property-video-contract";

export type VideoSurface = "portal" | "dashboard";
export type PendingPropertyVideo = { file: File; receipt?: string };

async function videoRequest(propertyId: string, surface: VideoSurface, body: Record<string, unknown>) {
  const response = await fetch("/api/real-estate/property-videos", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, propertyId, surface }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Could not attach video.");
  return result;
}

export async function attachPropertyVideo(propertyId: string, surface: VideoSurface, pending: PendingPropertyVideo) {
  const { file } = pending;
  if (!pending.receipt) {
    const { signedUrl, receipt } = await videoRequest(propertyId, surface, { action: "start", name: file.name, size: file.size, type: file.type });
    if (typeof signedUrl !== "string" || typeof receipt !== "string") throw new Error("Could not start video upload.");
    const form = new FormData();
    form.append("cacheControl", "900");
    form.append("", file.slice(0, file.size, PROPERTY_VIDEO_TYPE), file.name);
    // Try finishing this exact object even if the upload response was lost.
    // If storage has no valid object, allow a fresh upload on the next retry.
    pending.receipt = receipt;
    const uploaded = await fetch(signedUrl, { method: "PUT", headers: { "x-upsert": "false" }, body: form, signal: AbortSignal.timeout(120_000) }).then(r => r.ok, () => false);
    if (!uploaded) {
      try { await videoRequest(propertyId, surface, { action: "finish", receipt }); return; }
      catch { pending.receipt = undefined; throw new Error("Video upload did not finish. Try again."); }
    }
  }
  await videoRequest(propertyId, surface, { action: "finish", receipt: pending.receipt });
}
export { validatePropertyVideo };
