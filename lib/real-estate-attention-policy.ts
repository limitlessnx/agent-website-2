export const FOLLOWUP_OPEN_STATES = ["pending", "scheduled", "queued"];
export const INSPECTION_REVIEW_STATES = ["requested", "requested_verification", "unavailable"] as const;
export const OPEN_INSTALLMENT_STATES = ["active", "due_soon", "overdue"];

export function isDueFollowup(
  step: { status: string; scheduled_at: string; sequence_id: string | null },
  sequence: { status: string; consent_state: string } | undefined,
  now: number,
) {
  return FOLLOWUP_OPEN_STATES.includes(step.status) &&
    Date.parse(step.scheduled_at) <= now &&
    (!step.sequence_id || (sequence?.status === "active" && sequence.consent_state === "opted_in"));
}

export function lagosDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"].map(key => parts.find(part => part.type === key)?.value).join("-");
}
