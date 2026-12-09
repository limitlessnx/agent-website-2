export const PROPERTY_VIDEO_BUCKET = "limitless-property-videos";
export const PROPERTY_VIDEO_LIMIT = 16_000_000;
export const PROPERTY_VIDEO_TYPE = "video/mp4";

export function validatePropertyVideo(input: { name: string; size: number; type: string }) {
  if (!/^[^/\\\x00-\x1f\x7f]{1,180}\.mp4$/i.test(input.name) || (input.type !== PROPERTY_VIDEO_TYPE && input.type !== "")) {
    throw new Error("Choose an MP4 video.");
  }
  if (!Number.isSafeInteger(input.size) || input.size < 12 || input.size > PROPERTY_VIDEO_LIMIT) {
    throw new Error("Choose an MP4 video up to 16 MB.");
  }
}
