import type { ClientOnboardingProfile } from "@/lib/client-workspace-onboarding";

export function getOnboardingSections(profile: ClientOnboardingProfile) {
  return [
    { label: "Business information", saved: [profile.business_description, profile.website, profile.business_email, profile.phone, profile.country, profile.timezone, profile.staff_size].some(value => Boolean(value?.trim())) },
    { label: "Products, services & knowledge", saved: Object.values(profile.business_knowledge || {}).some(value => Boolean(value?.trim())) },
    { label: "Maia configuration", saved: Boolean(profile.ai_requirements?.trim() || profile.business_goals?.length) },
    { label: "Communication channels", saved: Boolean(profile.channels?.some(value => value !== "WhatsApp") || profile.whatsapp_preferences?.preferred_number || profile.existing_tools?.length) },
    { label: "Human handover", saved: Boolean(profile.human_contact_name?.trim() || profile.human_contact_email?.trim()) },
  ];
}
