// Pure import contract shared by the server action and tests.
const dailySeries = ["LOCKED IN","3AM","CEO MODE","FOCUS MODE","3AM","FLOW STATE","FOCUS MODE"] as const;
const collections = new Set(["tokyo","study","work","focus","lounge","meditation","rainy","afro"]);
const angles = ["task","atmosphere","identity","task","atmosphere","task","identity"];
const durations = new Set([1800,3600,5400,7200,10800]);
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid content plan");
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error("Invalid content field");
  return value.trim();
}
export function normalizeStudioPlan(raw: string) {
  if (typeof raw !== "string" || Buffer.byteLength(raw,"utf8") > 256 * 1024) throw new Error("Plan exceeds size limit");
  const input = object(JSON.parse(raw));
  const week = text(input.week,10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) throw new Error("Invalid week");
  const start = new Date(week+"T00:00:00Z");
  if (!Number.isFinite(start.getTime()) || start.toISOString().slice(0,10)!==week || start.getUTCDay()!==1) throw new Error("Week must start Monday");
  if (!Array.isArray(input.videos) || input.videos.length!==7) throw new Error("Seven daily videos required");
  const titles = new Set<string>();
  const videos = input.videos.map((value,i)=>{
    const v=object(value), date=new Date(start.getTime()+i*86400000).toISOString().slice(0,10);
    const id=week+"-"+String(i+1).padStart(2,"0"), title=text(v.title,200);
    const franchise=text(v.series,40), collection=text(v.collection,40), variant=text(v.variant,40);
    if(v.video_id!==id || v.publish_date!==date || v.angle!==angles[i] || v.publish!==false || franchise!==dailySeries[i] || !collections.has(collection) || !["baseline","atmospheric"].includes(variant) || typeof v.duration!=="number" || !durations.has(v.duration) || titles.has(title.toLowerCase())) throw new Error("Invalid or duplicate video");
    titles.add(title.toLowerCase());
    return {video_id:id,publish_date:date,title,series:franchise,angle:angles[i],duration:v.duration,collection,variant,visual_environment:text(v.visual_environment,2000),thumbnail_text:text(v.thumbnail_text,80),background_image_prompt:text(v.background_image_prompt,4000),motion_direction:text(v.motion_direction,2000),publish:false};
  });
  return {week,videos};
}
