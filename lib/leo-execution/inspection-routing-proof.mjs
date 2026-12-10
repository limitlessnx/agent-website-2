import { sameInspectionInstant } from "./inspection-booking-recovery-shadow.mjs";

// Phase C: no runtime callers. The approval snapshot must come from committed,
// authorized records; the current rows must be independently read in a tenant scope.
const text = (value) => typeof value === "string" && value.trim() === value && value !== "";
const denied = (reason) => ({ matches: false, reason });

export function checkInspectionRoutingProof({ organizationId, approved, resource, membership, integration, sourceSystem } = {}) {
  if (!text(organizationId) || !approved || approved.organizationId !== organizationId
    || approved.version !== 1 || !text(approved.sourceSystemId) || !text(approved.resourceId)
    || !text(approved.integrationId) || !text(approved.provider) || !text(approved.calendarId)
    || !text(approved.resourceTimeZone)
    || !(approved.membershipId === null || text(approved.membershipId)))
    return denied("invalid_approval");
  if (!sourceSystem || sourceSystem.organization_id !== organizationId || sourceSystem.id !== approved.sourceSystemId
    || sourceSystem.status !== "active") return denied("source_unverified");
  if (!resource || resource.organization_id !== organizationId || resource.id !== approved.resourceId)
    return denied("resource_scope");
  if (resource.status !== "active") return denied("resource_inactive");
  if (resource.provider !== approved.provider || resource.integration_id !== approved.integrationId
    || resource.external_calendar_id !== approved.calendarId || resource.timezone !== approved.resourceTimeZone)
    return denied("calendar_binding_changed");
  if (resource.assigned_membership_id !== approved.membershipId)
    return denied("staff_assignment_changed");
  if (!integration || integration.organization_id !== organizationId || integration.id !== approved.integrationId
    || integration.provider !== approved.provider || integration.status !== "connected")
    return denied("integration_unverified");
  if (approved.membershipId !== null) {
    if (!membership || membership.organization_id !== organizationId || membership.id !== approved.membershipId
      || membership.status !== "active") return denied("staff_unverified");
  } else if (membership != null) {
    return denied("unexpected_staff");
  }
  // This proves the saved binding is unchanged, not availability, authorization
  // to dispatch, or that the corresponding provider credential will be selected.
  return { matches: true, reason: "binding_matches" };
}

// Distinguishes the setup/selection generation from routine token refresh.
// Not proof of provider identity, writable-calendar access, or permission to send.
export function checkGoogleInspectionConnectionGeneration(input) {
  const binding = checkInspectionRoutingProof(input);
  if (!binding.matches) return binding;
  const { approved, integration } = input;
  if (approved.provider !== "google_calendar") return denied("unsupported_calendar_connection");
  if (integration.configuration?.calendar_selection_pending !== false)
    return denied("calendar_selection_unverified");
  if (!sameInspectionInstant(approved.connectionSelectedAt, integration.last_connected_at))
    return denied("connection_generation_unverified");
  return { matches: true, reason: "connection_generation_matches" };
}
