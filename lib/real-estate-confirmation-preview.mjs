/** A preview only. Never a delivery command. No client name or phone is required. */
export function formatInspectionConfirmationPreview({ property, startsAt, timezone, now = Date.now() }) {
  const label = typeof property === "string" ? property.trim().replace(/\s+/g, " ").slice(0, 150) : "";
  const date = new Date(startsAt);
  if (!label || !timezone || !Number.isFinite(date.getTime()) || date.getTime() <= now) return null;
  try {
    const day = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: timezone }).format(date);
    const time = new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: timezone }).format(date);
    const zoneLabel = timezone === "Africa/Lagos" ? "Lagos time" : timezone;
    return `Your inspection at ${label} is confirmed for ${day} at ${time} (${zoneLabel}). Reply here if you need directions or have any questions.`;
  } catch {
    return null;
  }
}
