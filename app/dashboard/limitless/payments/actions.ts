"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/admin-auth";
import { resolveAdminOrganizationScope } from "@/lib/admin-organization-scope";
import { normalizeLeadPhone, saveProgressiveLead } from "@/lib/lead-profile-service";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createPaymentPlan,
  createPaymentRecord,
  deletePaymentRecord,
  updatePaymentRecord,
  updatePaymentPlan,
  createReminderTemplate,
  updateReminderTemplate,
} from "@/lib/limitless-payments";
import { retryLimitlessInstallmentReminder } from "@/lib/limitless-installment-reminder-runtime";

import { requireRealEstateAccess } from "@/lib/real-estate-access";
import { realEstateWorkspacePaths } from "@/lib/real-estate-workspace";
import { assertFluxFeatureAccess } from "@/lib/flux-credits";

const paymentPaths=(form:FormData)=>realEstateWorkspacePaths(form.get("workspace_surface")==="portal"?"portal":"dashboard");

const CADENCES = new Set(["weekly", "biweekly", "monthly"]);

function money(value: FormDataEntryValue | null) {
  const parsed = Number(String(value || "0").replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function startAtFromForm(value: string) {
  if (!value) return new Date().toISOString();
  const date = new Date(`${value}T08:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw new Error("Enter a valid installment start date.");
  return date.toISOString();
}

function dateOnly(value: string, label: string, required: boolean) {
  if (!value && !required) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`Enter a valid ${label}.`);
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new Error(`Enter a valid ${label}.`);
  return value;
}

function startAtFromDueDate(value: string | null) {
  return value ? new Date(`${value}T00:00:00+01:00`).toISOString() : new Date().toISOString();
}

function endAtFromFinalDate(value: string | null) {
  return value ? new Date(`${value}T23:59:59.999+01:00`).toISOString() : null;
}

async function requireAdmin(formData:FormData) {
  if(formData.get("workspace_surface")==="portal") {
    const scope=await requireRealEstateAccess("payments.write","portal");
    if(formData.get("reminders_enabled")) await assertFluxFeatureAccess(scope.organizationId,"reminders");
    const propertyId=String(formData.get("property_id")||"").trim();
    if(propertyId) { const {data,error}=await createAdminClient().from("properties").select("id").eq("id",propertyId).eq("organization_id",scope.organizationId).maybeSingle();if(error)throw error;if(!data)throw new Error("Property not found in this organization."); }
    return {email:scope.actorId};
  }
  const session = await getAdminSession();
  if (!session) redirect("/login?next=/dashboard/limitless/payments");
  return session;
}

async function resolveScope(formData:FormData) {
  if(formData.get("workspace_surface")==="portal") {const scope=await requireRealEstateAccess("payments.write","portal");return {organizationId:scope.organizationId,companyName:scope.name};}
  const { organizationId, name } = await resolveAdminOrganizationScope();
  if (!organizationId || organizationId.startsWith("unavailable:")) {
    throw new Error("Active organization context is required.");
  }
  return { organizationId, companyName: name };
}

export async function createPaymentPlanAction(formData: FormData) {
  const session = await requireAdmin(formData);
  const { organizationId } = await resolveScope(formData);

  const contactId = String(formData.get("contact_id") || "").trim() || null;
  const manualName = String(formData.get("client_name_manual") || "").trim();
  const manualPhone = String(formData.get("client_phone_manual") || "").trim();
  const manualEmail = String(formData.get("client_email_manual") || "").trim();
  let clientName = String(formData.get("client_name") || manualName).trim();
  let clientPhone = String(formData.get("client_phone") || manualPhone).trim();
  let clientEmail = String(formData.get("client_email") || manualEmail).trim() || null;

  if (contactId) {
    const { data: contact, error } = await createAdminClient()
      .from("leads")
      .select("id,name,phone,email")
      .eq("organization_id", organizationId)
      .eq("id", contactId)
      .maybeSingle();
    if (error) throw error;
    if (!contact) throw new Error("The selected contact is not available in the active organization.");
    clientName = String(contact.name || "").trim();
    clientPhone = String(contact.phone || "").trim();
    clientEmail = contact.email ? String(contact.email) : null;
  }

  const propertyTitle = String(formData.get("property_title") || "").trim();
  const agreedAmount = money(formData.get("agreed_price"));
  const initialPaid = money(formData.get("amount_paid"));
  const installmentAmount = money(formData.get("installment_amount"));
  const frequency = String(formData.get("frequency") || "biweekly").trim();
  const remindersEnabled = formData.get("reminders_enabled") === "on";
  const firstReminderMode = String(formData.get("first_reminder_mode") || "due_date").trim();
  const nextDueDate = dateOnly(String(formData.get("next_due_date") || "").trim(), "next due date", initialPaid < agreedAmount);
  const finalDueDate = dateOnly(String(formData.get("final_due_date") || "").trim(), "final due date", false);
  const handoverAgentName = String(formData.get("handover_agent_name") || "Limitless Realty Handover").trim();
  const handoverAgentPhone = String(formData.get("handover_agent_phone") || "2348127753308").trim();
  const currency = String(formData.get("currency") || "NGN").trim().toUpperCase() || "NGN";

  if (finalDueDate && nextDueDate && finalDueDate < nextDueDate) {
    throw new Error("The final due date cannot be before the next due date.");
  }
  if (!clientName || !clientPhone || !propertyTitle) throw new Error("Client, phone, and property/service context are required.");
  if (agreedAmount <= 0) throw new Error("The agreed amount must be greater than zero.");
  if (initialPaid < 0 || initialPaid > agreedAmount) throw new Error("Amount paid must be between zero and the agreed amount.");
  if (installmentAmount <= 0 || installmentAmount > agreedAmount) throw new Error("The installment amount must be greater than zero and no greater than the agreed amount.");
  if (!CADENCES.has(frequency)) throw new Error("Invalid installment reminder cadence.");
  if (initialPaid < agreedAmount && !nextDueDate) throw new Error("An active installment plan requires a next due date to advance its payment schedule.");
  if (remindersEnabled && firstReminderMode !== "due_date") throw new Error("Reminders must use the next due date as their first reminder schedule.");
  if (remindersEnabled && initialPaid >= agreedAmount) throw new Error("A completed plan cannot have reminders enabled.");
  if (!handoverAgentName || !handoverAgentPhone) throw new Error("A handover agent name and WhatsApp number are required.");

  if (!contactId && manualName && manualPhone) {
    await saveProgressiveLead(organizationId, {
      name: manualName,
      phone: normalizeLeadPhone(manualPhone),
      email: manualEmail || undefined,
      status: "new",
      source: "installment_client_creation",
      campaign_eligible: true,
    });
  }

  const plan = await createPaymentPlan({
    organization_id: organizationId,
    contact_id: contactId,
    client_name: clientName,
    client_phone: clientPhone,
    client_email: clientEmail,
    property_id: String(formData.get("property_id") || "").trim() || null,
    property_title: propertyTitle,
    agreed_price: agreedAmount,
    installment_amount: installmentAmount,
    currency,
    payment_type: "installment",
    frequency,
    next_due_date: nextDueDate,
    final_due_date: finalDueDate,
    start_at: startAtFromDueDate(nextDueDate),
    end_at: endAtFromFinalDate(finalDueDate),
    next_reminder_at: null,
    handover_agent_name: handoverAgentName,
    handover_agent_phone: handoverAgentPhone,
    notes: String(formData.get("notes") || "").trim() || null,
    reminders_enabled: remindersEnabled,
    status: initialPaid >= agreedAmount ? "completed" : "active",
  });

  if (initialPaid > 0) {
    await createPaymentRecord({
      organization_id: organizationId,
      payment_plan_id: plan.id,
      amount: initialPaid,
      payment_date: nextDueDate || new Date().toISOString().slice(0, 10),
      payment_method: String(formData.get("payment_method") || "other").trim() || "other",
      payment_reference: String(formData.get("payment_reference") || "").trim() || null,
      notes: "Initial amount recorded when the installment plan was created.",
      advances_installment_schedule: false,
      created_by: session.email,
    });
  }

  revalidatePath(paymentPaths(formData).payments);
  revalidatePath(`${paymentPaths(formData).payments}/installments`);
  redirect(`${paymentPaths(formData).payments}/installments?success=installment-created`);
}

export async function createOutrightPaymentAction(formData: FormData) {
  const session = await requireAdmin(formData);
  const { organizationId } = await resolveScope(formData);

  const contactId = String(formData.get("contact_id") || "").trim() || null;
  const manualName = String(formData.get("client_name_manual") || "").trim();
  const manualPhone = String(formData.get("client_phone_manual") || "").trim();
  const manualEmail = String(formData.get("client_email_manual") || "").trim();
  let clientName = String(formData.get("client_name") || manualName).trim();
  let clientPhone = String(formData.get("client_phone") || manualPhone).trim();
  let clientEmail = String(formData.get("client_email") || manualEmail).trim() || null;

  if (contactId) {
    const { data: contact, error } = await createAdminClient()
      .from("leads")
      .select("id,name,phone,email")
      .eq("organization_id", organizationId)
      .eq("id", contactId)
      .maybeSingle();
    if (error) throw error;
    if (!contact) throw new Error("The selected contact is not available in the active organization.");
    clientName = String(contact.name || "").trim();
    clientPhone = String(contact.phone || "").trim();
    clientEmail = contact.email ? String(contact.email) : null;
  }

  const propertyTitle = String(formData.get("property_title") || "").trim();
  const amount = money(formData.get("amount"));
  const paymentDateValue = String(formData.get("payment_date") || "").trim();
  const paymentAt = startAtFromForm(paymentDateValue);
  const paymentEndAt = endAtFromFinalDate(paymentDateValue);
  const currency = String(formData.get("currency") || "NGN").trim().toUpperCase() || "NGN";

  if (!clientName || !clientPhone || !propertyTitle) {
    throw new Error("Client, phone, and property are required for an outright payment.");
  }
  if (amount <= 0) throw new Error("The outright payment amount must be greater than zero.");

  if (!contactId && manualName && manualPhone) {
    await saveProgressiveLead(organizationId, {
      name: manualName,
      phone: normalizeLeadPhone(manualPhone),
      email: manualEmail || undefined,
      status: "new",
      source: "outright_property_payment",
      campaign_eligible: true,
    });
  }

  const plan = await createPaymentPlan({
    organization_id: organizationId,
    contact_id: contactId,
    client_name: clientName,
    client_phone: clientPhone,
    client_email: clientEmail,
    property_id: String(formData.get("property_id") || "").trim() || null,
    property_title: propertyTitle,
    agreed_price: amount,
    currency,
    payment_type: "outright",
    frequency: "monthly",
    start_at: paymentAt,
    end_at: paymentEndAt,
    next_reminder_at: null,
    handover_agent_name: null,
    handover_agent_phone: null,
    notes: String(formData.get("notes") || "").trim() || "Outright property payment recorded.",
    reminders_enabled: false,
    status: "completed",
  });

  await createPaymentRecord({
    organization_id: organizationId,
    payment_plan_id: plan.id,
    amount,
    payment_date: paymentDateValue || new Date().toISOString().slice(0, 10),
    payment_method: String(formData.get("payment_method") || "other").trim() || "other",
    payment_reference: String(formData.get("payment_reference") || "").trim() || null,
    notes: String(formData.get("notes") || "").trim() || "Outright property payment recorded.",
    created_by: session.email,
  });

  revalidatePath(paymentPaths(formData).payments);
  redirect(paymentPaths(formData).payments);
}

export async function recordPaymentAction(formData: FormData) {
  const session = await requireAdmin(formData);
  const { organizationId } = await resolveScope(formData);
  const planId = String(formData.get("payment_plan_id") || "");
  const amount = money(formData.get("amount"));
  if (!planId || amount <= 0) throw new Error("Select a payment plan and enter a valid payment amount.");

  const { data: plan, error } = await createAdminClient()
    .from("payment_plans")
    .select("id,agreed_price,total_paid,status")
    .eq("organization_id", organizationId)
    .eq("id", planId)
    .maybeSingle();
  if (error) throw error;
  if (!plan) throw new Error("The installment plan is not available in the active organization.");
  if (Number(plan.total_paid || 0) + amount > Number(plan.agreed_price || 0)) {
    throw new Error("Payment cannot exceed the remaining outstanding balance.");
  }

  await createPaymentRecord({
    organization_id: organizationId,
    payment_plan_id: planId,
    amount,
    payment_date: String(formData.get("payment_date") || new Date().toISOString().slice(0, 10)),
    payment_method: String(formData.get("payment_method") || "").trim() || null,
    payment_reference: String(formData.get("payment_reference") || "").trim() || null,
    notes: String(formData.get("notes") || "").trim() || null,
    created_by: session.email,
  });
  revalidatePath(paymentPaths(formData).payments);
}

export async function updatePaymentRecordAction(formData: FormData) {
  await requireAdmin(formData);
  const { organizationId } = await resolveScope(formData);
  const recordId = String(formData.get("payment_record_id") || "");
  const amount = money(formData.get("amount"));
  if (!recordId || amount <= 0) throw new Error("A valid payment record and amount are required.");
  await updatePaymentRecord(organizationId, recordId, {
    amount,
    payment_date: String(formData.get("payment_date") || "").trim() || new Date().toISOString().slice(0, 10),
    payment_method: String(formData.get("payment_method") || "").trim() || null,
    payment_reference: String(formData.get("payment_reference") || "").trim() || null,
    notes: String(formData.get("notes") || "").trim() || null,
  });
  revalidatePath(paymentPaths(formData).payments);
}

export async function deletePaymentRecordAction(formData: FormData) {
  await requireAdmin(formData);
  const { organizationId } = await resolveScope(formData);
  const recordId = String(formData.get("payment_record_id") || "");
  if (!recordId) throw new Error("Payment record is required.");
  await deletePaymentRecord(organizationId, recordId);
  revalidatePath(paymentPaths(formData).payments);
}

export async function updatePlanStatusAction(formData: FormData) {
  await requireAdmin(formData);
  const { organizationId } = await resolveScope(formData);
  const planId = String(formData.get("payment_plan_id") || "");
  const status = String(formData.get("status") || "active");
  const frequency = String(formData.get("frequency") || "").trim();

  if (!["active", "due_soon", "overdue", "completed", "paused", "cancelled"].includes(status)) throw new Error("Invalid installment plan status.");
  if (frequency && !CADENCES.has(frequency)) throw new Error("Invalid installment cadence.");

  const { data: existingPlan, error: existingPlanError } = await createAdminClient()
    .from("payment_plans")
    .select("id,payment_type,installment_amount,next_due_date,reminders_enabled")
    .eq("organization_id", organizationId)
    .eq("id", planId)
    .maybeSingle();
  if (existingPlanError) throw existingPlanError;
  if (!existingPlan) throw new Error("The installment plan is not available in the active organization.");
  if (status === "active" && (existingPlan.payment_type !== "installment" || Number(existingPlan.installment_amount || 0) <= 0 || !dateOnly(String(existingPlan.next_due_date || ""), "next due date", true))) {
    throw new Error("Reminders require a valid installment amount and next due date.");
  }

  const payload: Record<string, unknown> = {
    status,
    reminders_enabled: status === "active" ? true : existingPlan.reminders_enabled,
  };
  if (frequency) {
    payload.frequency = frequency;
  }
  if (status === "completed") payload.reminders_enabled = false;

  await updatePaymentPlan(organizationId, planId, payload);
  revalidatePath(paymentPaths(formData).payments);
}

export async function retryReminderAttemptAction(formData: FormData) {
  await requireAdmin(formData);
  const { organizationId } = await resolveScope(formData);
  const planId = String(formData.get("payment_plan_id") || "").trim();
  const attemptId = String(formData.get("reminder_attempt_id") || "").trim();
  if (!planId || !attemptId) throw new Error("A failed reminder attempt and installment plan are required.");
  await retryLimitlessInstallmentReminder({ organizationId, planId, attemptId });
  revalidatePath(paymentPaths(formData).payments);
  revalidatePath(`${paymentPaths(formData).payments}/installments`);
}

export async function saveReminderTemplateAction(formData: FormData) {
  await requireAdmin(formData);
  const { organizationId } = await resolveScope(formData);
  const id = String(formData.get("template_id") || "");
  const payload = {
    name: String(formData.get("name") || "Installment Payment Reminder").trim(),
    position: 1,
    timing_direction: String(formData.get("timing_direction") || "on").trim(),
    timing_days: Number(formData.get("timing_days") || 0),
    channel: "whatsapp",
    message_template: String(formData.get("message_template") || "").trim(),
    escalation_action: "Routine customer check-in. No escalation.",
    enabled: formData.get("enabled") === "on",
  };
  if (!payload.message_template) throw new Error("Reminder template content is required.");
  if (!["before", "on", "after"].includes(payload.timing_direction)) throw new Error("Invalid reminder timing direction.");
  if (!Number.isInteger(payload.timing_days) || payload.timing_days < 0) throw new Error("Reminder timing days must be a non-negative whole number.");
  if (!payload.message_template.includes("{{installment_amount}}") || !payload.message_template.includes("{{due_date}}")) throw new Error("Reminder content must include installment amount and due date placeholders.");
  if (id) await updateReminderTemplate(organizationId, id, payload);
  else await createReminderTemplate(organizationId, payload);
  revalidatePath(`${paymentPaths(formData).payments}/installments`);
}
