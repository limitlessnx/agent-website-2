const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Disabled unless all three exact IDs and a short expiry are independently set.
// Never discovers recipients or changes any tenant campaign flags.
export function readInspectionConfirmationPilot(env, now = Date.now()) {
  if (env.MAIA_INSPECTION_CONFIRMATION_PILOT !== "enabled") return null;
  const organizationId = env.MAIA_INSPECTION_CONFIRMATION_ORG_ID;
  const inspectionId = env.MAIA_INSPECTION_CONFIRMATION_INSPECTION_ID;
  const customerId = env.MAIA_INSPECTION_CONFIRMATION_CUSTOMER_ID;
  const expires = Date.parse(env.MAIA_INSPECTION_CONFIRMATION_EXPIRES_AT ?? "");
  return [organizationId, inspectionId, customerId].every(id => typeof id === "string" && uuid.test(id))
    && expires > now && expires - now <= 3600_000
    ? { organizationId, inspectionId, customerId, expires } : null;
}

export function verifiedMetaInbound({ event, senderId, phone, now = Date.now() }) {
  const digits = s => String(s ?? "").replace(/\D/g, "");
  if (!event || !/^\d+$/.test(senderId) || !/^\d{8,15}$/.test(phone)
    || digits(event.customer_phone) !== phone || String(event.payload?.phoneNumberId ?? "") !== senderId) return null;
  const timestamp = String(event.payload?.timestamp ?? "");
  if (!/^\d{10}$/.test(timestamp)) return null;
  const at = Number(timestamp) * 1000;
  if (at > now || now - at >= 86400_000) return null;
  // Even if the inbound projection was written before a STOP was processed.
  if (typeof event.message !== "string" || /\b(stop|unsubscribe|opt[- ]?out|remove me from|(?:do not|don't) (?:send|message|contact)|no more messages)\b/i.test(event.message)) return null;
  return new Date(at).toISOString();
}

export async function runPreparedInspectionConfirmation(deps) {
  // Claim must be an atomic held -> submitting update, not a read-then-write.
  if (!await deps.claim()) return { status: "not_claimed" };
  let result;
  try {
    const response = await deps.submit();
    result = typeof response.providerMessageId === "string" && /^wamid\.[\w.=+/-]{1,490}$/.test(response.providerMessageId)
      ? { status: "accepted", providerMessageId: response.providerMessageId }
      : { status: "unknown" };
  } catch (error) {
    const code = /^\d{1,12}$/.test(String(error?.code ?? "")) ? String(error.code) : null;
    const http = Number(error?.status);
    result = http >= 400 && http < 500 && http !== 408
      ? { status: "failed", errorCode: code } : { status: "unknown", errorCode: code };
  }
  // If recording the receipt fails, leave submitting; never send on retry.
  await deps.finish(result);
  return { status: result.status };
}

export function inspectionConfirmationDeliveryLabel(attempt, receipt) {
  if (!attempt || ["held", "withdrawn"].includes(attempt)) return null;
  if (receipt === "delivered" || receipt === "read") return "WhatsApp confirmation delivered";
  if (["failed", "blocked"].includes(receipt) || attempt === "failed") return "WhatsApp confirmation failed";
  if (attempt === "accepted") return "WhatsApp accepted the confirmation · Delivery not verified";
  return "WhatsApp confirmation · Delivery not verified";
}
