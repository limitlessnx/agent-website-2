import type { FluxCreditAction, FluxFeatureKey } from "@/lib/fluxknight-plans";

type Lane = "maia_dedicated" | "maia_tenant" | "leo_crm" | "workflow_registry" | "communication_runtime" | "provider_adapter";
type Kind = "ai_request" | "workflow_execution" | "communication" | "third_party";
type Channel = "whatsapp" | "email" | "voice" | "web" | "internal";
type Unit = "request" | "execution" | "message" | "second" | "byte";
type CreditLink = { mode: "reservation" | "ledger"; source: string; action: FluxCreditAction } | { mode: "unlinked" };

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const stableSuffix = /^[a-z0-9_-]{1,48}$/;

/**
 * Correlation metadata only. Call from a scoped server path with persisted
 * internal IDs, never a destination, model argument, or external webhook ID.
 * This is not a reservation or a charge, and cannot authorize either.
 * Existing operation IDs, sources and pricing must remain unchanged.
 */
export function operationMeteringMetadata(input: {
  organizationId?: string | null;
  executionAnchor?: string | null;
  step: string;
  lane: Lane;
  kind: Kind;
  channel: Channel;
  unit: Unit;
  feature?: FluxFeatureKey;
  credit: CreditLink;
}): Record<string, string | number> {
  const org = input.organizationId;
  const anchor = input.executionAnchor;
  if (!org || !anchor || !uuid.test(org) || !uuid.test(anchor) || !stableSuffix.test(input.step)) return {};
  const scope = org.toLowerCase(), root = anchor.toLowerCase();
  return {
    metering_version: 1,
    metering_organization_id: scope,
    metering_execution_anchor: root,
    metering_operation_key: `${scope}:${input.lane}:${root}:${input.kind}:${input.step}`,
    metering_lane: input.lane,
    metering_kind: input.kind,
    metering_channel: input.channel,
    metering_unit: input.unit,
    ...(input.feature ? { metering_feature: input.feature } : {}),
    metering_credit_link: input.credit.mode,
    ...(input.credit.mode === "unlinked" ? {} : { metering_credit_source: input.credit.source, metering_credit_action: input.credit.action }),
  };
}
