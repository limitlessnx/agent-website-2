export type RealEstateSurface = "dashboard" | "portal";

/** Shared features; the surface changes navigation, never tenant ownership. */
export function realEstateWorkspacePaths(surface: RealEstateSurface = "dashboard") {
  const portal = surface === "portal";
  const root = portal ? "/portal/real-estate" : "/dashboard/real-estate";
  return {
    home: portal ? "/portal" : "/dashboard",
    operations: root,
    estates: `${root}/estates`,
    properties: `${root}/properties`,
    inspections: `${root}/inspections`,
    automation: `${root}/operations`,
    leo: `${root}/leo`,
    propertyEditor: portal ? `${root}/property-editor` : "/dashboard/limitless/properties",
    media: portal ? `${root}/media` : "/dashboard/limitless/media",
    payments: portal ? `${root}/payments` : "/dashboard/limitless/payments",
    followups: portal ? `${root}/followups` : "/dashboard/limitless/followups",
    maia: portal ? `${root}/maia` : "/dashboard/limitless/agentic",
    leads: portal ? "/portal/customers" : "/dashboard/limitless/leads",
    campaigns: portal ? "/portal/campaigns" : "/dashboard/limitless/campaigns",
    conversations: portal ? "/portal/conversations" : "/dashboard/conversations",
    knowledge: portal ? "/portal/setup#knowledge" : "/dashboard/knowledge",
    integrations: portal ? "/portal/integrations" : "/dashboard/limitless/integrations",
    dailyBriefs: portal ? `${root}/daily-briefs` : "/dashboard/limitless/daily-briefs",
    social: portal ? "/portal/integrations#social" : "/dashboard/social",
    activity: portal ? "/portal/real-estate/daily-briefs" : "/dashboard/activity",
    analytics: portal ? "/portal/analytics" : "/dashboard/analytics",
  };
}
