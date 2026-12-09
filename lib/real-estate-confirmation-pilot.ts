import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeLimitlessPhone, limitlessPhoneCandidates } from "@/lib/limitless-followup-contract";
import { resolveActiveRealEstateOrganization } from "@/lib/real-estate-organization";
import { formatInspectionConfirmationPreview } from "@/lib/real-estate-confirmation-preview.mjs";
import { readInspectionConfirmationPilot, runPreparedInspectionConfirmation, verifiedMetaInbound } from "@/lib/real-estate-confirmation-delivery.mjs";
import { resolveTenantWhatsAppCredentials } from "@/lib/whatsapp-credentials";
import { sendWhatsAppMessage } from "@/lib/whatsapp-delivery";

const affirmative = (value: unknown) => ["true", "1", "yes"].includes(String(value ?? "").toLowerCase());
const restrictedContact = (status: unknown, metadata: Record<string, unknown> = {}) =>
  ["archived", "blocked", "opted_out", "do_not_contact", "invalid"].includes(String(status ?? "").toLowerCase())
  || ["opted_out", "whatsapp_opted_out", "do_not_contact"].some(key => affirmative(metadata?.[key]));

/** No network or database access when the pilot is disabled. */
export async function runConfiguredInspectionConfirmationPilot() {
  const pilot = readInspectionConfirmationPilot(process.env);
  if (!pilot) return { status: "disabled" };
  const { organizationId, inspectionId, customerId } = pilot;
  const db = createAdminClient();
  const organization = await resolveActiveRealEstateOrganization(db, organizationId);
  if (!organization || ["outbound_disabled", "qa_outbound_disabled", "whatsapp_outbound_disabled", "outbound_hold"].some(key => affirmative(organization.metadata[key]))) {
    return { status: "workspace_held" };
  }
  const { data: row, error } = await db.from("real_estate_inspection_confirmations")
    .select("status,property_id,starts_at,timezone").eq("organization_id", organizationId).eq("inspection_id", inspectionId).eq("customer_id", customerId).maybeSingle();
  if (error) throw error;
  if (!row || row.status !== "held") return { status: "not_held" };

  const [customer, property, credentials] = await Promise.all([
    db.from("crm_customers").select("phone,status,metadata").eq("organization_id", organizationId).eq("id", customerId).maybeSingle(),
    db.from("properties").select("title").eq("organization_id", organizationId).eq("id", row.property_id).eq("status", "active").maybeSingle(),
    resolveTenantWhatsAppCredentials(db, organizationId, { allowLegacyDelivery: true }),
  ]);
  if (customer.error) throw customer.error;
  if (property.error) throw property.error;
  if (!customer.data || restrictedContact(customer.data.status, customer.data.metadata) || credentials.providerFamily !== "meta") return { status: "contact_held" };
  const phone = normalizeLimitlessPhone(customer.data.phone);
  const text = formatInspectionConfirmationPreview({ property: property.data?.title || null,startsAt: row.starts_at,timezone: row.timezone });
  if (!text || !/^\d{8,15}$/.test(phone)) return { status: "booking_held" };
  const [window, legacy] = await Promise.all([
    db.from("real_estate_customer_service_windows").select("last_provider_message_id").eq("organization_id", organizationId)
      .eq("provider", "meta_whatsapp").eq("phone_normalized", phone).maybeSingle(),
    db.from("leads").select("opted_out,status").eq("organization_id", organizationId).in("phone", limitlessPhoneCandidates(phone)).limit(21),
  ]);
  if (window.error) throw window.error;
  if (legacy.error) throw legacy.error;
  if ((legacy.data?.length ?? 0) >= 21 || legacy.data?.some(lead => affirmative(lead.opted_out) || restrictedContact(lead.status))) return { status: "contact_held" };
  const externalId = String(window.data?.last_provider_message_id || "");
  if (!externalId.startsWith("wamid.")) return { status: "window_held" };
  // The projection is scoped by tenant and phone, but not by sender. Confirm
  // the verified webhook's original timestamp and sender before claiming.
  const [dedicated, generic] = await Promise.all([
    db.from("maia_inbound_events").select("customer_phone,payload,message").eq("organization_id", organizationId).eq("channel", "whatsapp")
      .eq("provider", "meta_whatsapp").eq("external_event_id", externalId).eq("status", "completed").limit(2),
    db.from("channel_inbound_events").select("customer_phone,payload,message").eq("organization_id", organizationId).eq("channel", "whatsapp")
      .eq("provider", "meta_whatsapp").eq("external_event_id", externalId).eq("status", "completed").eq("customer_id", customerId).limit(2),
  ]);
  if (dedicated.error) throw dedicated.error;
  if (generic.error) throw generic.error;
  const candidates = [...(dedicated.data || []), ...(generic.data || [])];
  if (candidates.length !== 1) return { status: "window_held" };
  const confirmedInboundAt = verifiedMetaInbound({ event: candidates[0], senderId: credentials.phoneNumberId, phone });
  if (!confirmedInboundAt || Date.now() >= pilot.expires) return { status: "window_held" };
  const customerPhone = String(customer.data.phone);
  return runPreparedInspectionConfirmation({
    claim: async () => {
      const claim = await db.rpc("claim_real_estate_inspection_confirmation", { p_org: organizationId, p_inspection: inspectionId,
        p_customer: customerId, p_starts_at: row.starts_at, p_timezone: row.timezone, p_phone: customerPhone });
      if (claim.error) throw claim.error;
      return claim.data === true;
    },
    submit: () => {
      if (Date.now() >= pilot.expires) throw Object.assign(new Error("Inspection pilot expired before submission."),{status:409});
      return sendWhatsAppMessage({ organizationId,to:phone,text,lastCustomerMessageAt:confirmedInboundAt,
        deliveryMode:"direct",recipientType:"customer",textOnly:true,expectedMetaPhoneNumberId:credentials.phoneNumberId,
        signal:AbortSignal.timeout(Math.max(1,Math.min(10_000,pilot.expires-Date.now()))) });
    },
    finish: async (result) => {
      const write = await db.from("real_estate_inspection_confirmations").update({
        status:result.status,provider_message_id:result.providerMessageId || null,
        provider_error_code:result.errorCode || null, updated_at:new Date().toISOString(),
      }).eq("organization_id",organizationId).eq("inspection_id",inspectionId).eq("customer_id",customerId)
        .eq("status","submitting").select("inspection_id").maybeSingle();
      if (write.error || !write.data) throw new Error("Inspection confirmation submission requires reconciliation.");
    },
  });
}
