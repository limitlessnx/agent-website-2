import { requireRealEstateAccess } from "@/lib/real-estate-access";
import { realEstateWorkspacePaths } from "@/lib/real-estate-workspace";
import PaymentSurfaceField from "@/components/real-estate/PaymentSurfaceField";
import { resolveAdminOrganizationScope } from "@/lib/admin-organization-scope";
import Link from "next/link";
import { CreditCard, BellRing, WalletCards, AlertTriangle } from "@/components/admin/ServerIcons";
import { getPaymentPlans, getPaymentRecords, getReminderAttempts, getReminderTemplates, formatMoney } from "@/lib/limitless-payments";
import { getProperties } from "@/lib/limitless-data";
import { getInstallmentReminderCounts } from "@/lib/installment-reminder-counts";
import { getCampaignAudienceLeads } from "@/lib/lead-profile-service";
import { createOutrightPaymentAction, createPaymentPlanAction, recordPaymentAction, retryReminderAttemptAction, saveReminderTemplateAction, updatePlanStatusAction } from "@/app/dashboard/limitless/payments/actions";
import ContactPicker from "@/components/admin/ContactPicker";
import PaymentRecordActions from "@/app/dashboard/limitless/payments/PaymentRecordActions";
import PaymentSubmitButton from "@/app/dashboard/limitless/payments/PaymentSubmitButton";
import "@/app/dashboard/limitless/payments/payments.css";

export const dynamic = "force-dynamic";

export default async function PaymentsPage({surface="dashboard"}:{surface?:"dashboard"|"portal"}={}) {
  const scope = surface === "portal" ? await requireRealEstateAccess("payments.read","portal") : await resolveAdminOrganizationScope();
  const { organizationId } = scope;
  const paths=realEstateWorkspacePaths(surface);
  let plans = [] as Awaited<ReturnType<typeof getPaymentPlans>>;
  let records = [] as Awaited<ReturnType<typeof getPaymentRecords>>;
  let templates = [] as Awaited<ReturnType<typeof getReminderTemplates>>;
  let failedAttempts = [] as Awaited<ReturnType<typeof getReminderAttempts>>;
  let error = "";
  const [properties, contacts, reminderCounts] = await Promise.all([getProperties(200, organizationId), getCampaignAudienceLeads(organizationId, 1000), getInstallmentReminderCounts(organizationId).catch(() => null)]);
  try {
    [plans, records, templates, failedAttempts] = await Promise.all([getPaymentPlans(organizationId, 250), getPaymentRecords(organizationId, 500), getReminderTemplates(organizationId), getReminderAttempts(organizationId)]);
  } catch (cause) {
    error = cause instanceof Error ? cause.message : "Payment tables are not ready.";
  }

  const agreed = plans.reduce((sum, plan) => sum + Number(plan.agreed_price || 0), 0);
  const paid = plans.reduce((sum, plan) => sum + Number(plan.total_paid || 0), 0);
  const outstanding = plans.reduce((sum, plan) => sum + Number(plan.outstanding_balance || 0), 0);
  const overdue = plans.filter((plan) => plan.status === "overdue").length;
  const planById = new Map(plans.map((plan) => [plan.id, plan]));

  return (
    <div className="admin-page payment-page real-estate-page">
      <div className="admin-page-header">
        <div><p className="admin-kicker">{scope.name}</p><h1>Payments & Installments</h1><p>Track outright property payments, installment plans, collections, outstanding balances, and reminder follow-up.</p></div>
        <div className="admin-page-actions"><a href="#add-outright-payment" className="admin-button secondary">+ Add outright payment</a><Link href={`${paths.payments}/installments`} className="admin-button">Open installment management →</Link></div>
      </div>

      <div className="admin-metric-grid">
        <article className="admin-metric-card"><p><WalletCards size={15}/> Installment payments</p><strong>{plans.length}</strong><span>Active and historical client plans</span></article>
        <Link href={`${paths.payments}/installments`} className="admin-metric-card" style={{ textDecoration: "none" }}><p><WalletCards size={15}/> Revenue amount</p><strong>{formatMoney(agreed, plans[0]?.currency || "NGN")}</strong><span>Open installment client management →</span></Link>
        <article className="admin-metric-card"><p><CreditCard size={15}/> Total paid</p><strong>{formatMoney(paid, plans[0]?.currency || "NGN")}</strong><span>Recorded payments</span></article>
        <article className="admin-metric-card"><p><BellRing size={15}/> Outstanding</p><strong>{formatMoney(outstanding, plans[0]?.currency || "NGN")}</strong><span>Pending collection</span></article>
        <article className="admin-metric-card"><p><AlertTriangle size={15}/> Overdue</p><strong>{overdue}</strong><span>Plans needing attention</span></article>
      </div>

      <section className="admin-panel" id="reminder-status" aria-labelledby="reminder-status-heading">
        <div className="admin-panel-header"><div><h2 id="reminder-status-heading">Installment reminder status</h2><p>Current enabled plans and recorded reminder attempts. Provider acceptance does not confirm delivery.</p></div></div>
        {!reminderCounts ? <p role="alert">Installment reminder counts are temporarily unavailable. Refresh to retry.</p> : <div className="admin-metric-grid">
          {[
            ["Active reminder plans", reminderCounts.activePlans, "Active installment plans with reminders enabled and a balance remaining"],
            ["Pending attempts", reminderCounts.pending, "Recorded attempts awaiting an outcome"],
            ["Provider accepted", reminderCounts.accepted, "All-time accepted attempts; check receipts for delivery"],
            ["Failed attempts", reminderCounts.failed, "All-time explicitly failed attempts; review below"],
            ["Unknown outcomes", reminderCounts.unknown, "Reconcile before considering any retry"],
          ].map(([label, count, detail]) => <article className="admin-metric-card" key={label}><p>{label}</p><strong>{count}</strong><span>{detail}</span></article>)}
        </div>}
      </section>

      {error ? <section className="admin-panel" role="alert"><p className="admin-empty">Payment data could not be loaded. Refresh to retry.</p></section> : null}

      <section className="admin-panel outright-payment-panel" id="add-outright-payment">
        <div className="admin-panel-header">
          <div>
            <h2>Record outright property payment</h2>
            <p>Use this when a property has been paid in full. It records the payment as completed and does not create an installment reminder plan.</p>
          </div>
        </div>
        <form action={createOutrightPaymentAction} className="payment-form"><PaymentSurfaceField/>
          <ContactPicker contacts={contacts} />
          <select name="property_id"><option value="">Select property</option>{properties.map((property)=><option key={property.id} value={property.id}>{property.title}</option>)}</select>
          <input name="property_title" placeholder="Property title" required />
          <input name="amount" type="number" min="0.01" step="0.01" placeholder="Full amount paid" required />
          <select name="currency" defaultValue="NGN"><option value="NGN">NGN · Nigerian Naira</option><option value="USD">USD · US Dollar</option><option value="GBP">GBP · British Pound</option><option value="EUR">EUR · Euro</option><option value="GHS">GHS · Ghanaian Cedi</option><option value="KES">KES · Kenyan Shilling</option></select>
          <label>Payment date<input name="payment_date" type="date" defaultValue={new Date().toISOString().slice(0,10)} required /></label>
          <select name="payment_method"><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="card">Card</option><option value="other">Other</option></select>
          <input name="payment_reference" placeholder="Payment reference" />
          <textarea name="notes" placeholder="Notes" rows={3} />
          <PaymentSubmitButton>Save outright payment</PaymentSubmitButton>
        </form>
      </section>

      <div className="payment-grid">
        <section className="admin-panel">
          <div className="admin-panel-header"><div><h2>Create installment plan</h2><p>Add the client, property, pricing, and due dates.</p></div></div>
          <form action={createPaymentPlanAction} className="payment-form"><PaymentSurfaceField/>
            <ContactPicker contacts={contacts} />
            <input name="client_name_manual" placeholder="New client name (if not in leads)" />
            <input name="client_phone_manual" placeholder="New client phone (if not in leads)" />
            <input name="client_email_manual" type="email" placeholder="New client email (optional)" />
            <select name="property_id"><option value="">Select property</option>{properties.map((property)=><option key={property.id} value={property.id}>{property.title}</option>)}</select>
            <input name="property_title" placeholder="Property title" required />
            <input name="agreed_price" type="number" min="0.01" step="0.01" placeholder="Agreed price (₦)" required />
            <label>Amount paid so far<input name="amount_paid" type="number" min="0" step="0.01" placeholder="0" defaultValue="0" /></label>
            <input name="installment_amount" type="number" min="0.01" step="0.01" placeholder="Installment amount (₦)" required />
            <select name="frequency" defaultValue="biweekly"><option value="biweekly">Bi-weekly</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select>
            <label>Next due date<input name="next_due_date" type="date" required /></label>
            <label>Final due date<input name="final_due_date" type="date" /></label>
            <input type="hidden" name="first_reminder_mode" value="due_date" />
            <div className="payment-reminder-schedule-card"><strong>First reminder</strong><span>Derived from the next due date at 19:30 Africa/Lagos. Before/on/after timing is controlled by the saved reminder template.</span></div>
            <textarea name="notes" placeholder="Notes" rows={3} />
            <label className="payment-check"><input name="reminders_enabled" type="checkbox" defaultChecked={surface!=="portal"} /> Enable reminders</label>
            <PaymentSubmitButton>Create plan</PaymentSubmitButton>
          </form>
        </section>

        <section className="admin-panel">
          <div className="admin-panel-header"><div><h2>Record payment</h2><p>Balance updates automatically after every entry.</p></div></div>
          <form action={recordPaymentAction} className="payment-form"><PaymentSurfaceField/>
            <select name="payment_plan_id" required><option value="">Select client plan</option>{plans.map((plan)=><option key={plan.id} value={plan.id}>{plan.client_name} · {plan.property_title}</option>)}</select>
            <input name="amount" type="number" min="1" placeholder="Amount paid (₦)" required />
            <input name="payment_date" type="date" defaultValue={new Date().toISOString().slice(0,10)} required />
            <select name="payment_method"><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="card">Card</option><option value="other">Other</option></select>
            <input name="payment_reference" placeholder="Payment reference" />
            <textarea name="notes" placeholder="Payment notes" rows={3} />
            <PaymentSubmitButton>Record payment</PaymentSubmitButton>
          </form>
        </section>
      </div>

      <section className="admin-panel">
        <div className="admin-panel-header"><div><h2>Payment plans</h2><p>Outstanding balance equals agreed price minus all recorded payments.</p></div></div>
        <div className="payment-plan-list">
          {plans.map((plan)=><article key={plan.id} className="payment-plan-card">
            <div><strong>{plan.client_name}</strong><span>{plan.client_phone} · {plan.property_title}</span></div>
            <div className="payment-figures"><span>Agreed <b>{formatMoney(plan.agreed_price, plan.currency || "NGN")}</b></span><span>Paid <b>{formatMoney(plan.total_paid, plan.currency || "NGN")}</b></span><span>Outstanding <b>{formatMoney(plan.outstanding_balance, plan.currency || "NGN")}</b></span></div>
            <div className="payment-meta"><span>Type: {plan.payment_type === "outright" ? "Outright" : "Installment"}</span><span>End date: {plan.end_at ? new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(new Date(plan.end_at)) : "Not set"}</span><span>Reminders: {plan.reminders_enabled ? "Enabled" : "Stopped"}</span></div>
            <form action={updatePlanStatusAction} className="payment-status-form"><PaymentSurfaceField/><input type="hidden" name="payment_plan_id" value={plan.id}/><select name="status" defaultValue={plan.status}><option value="active">Active</option><option value="due_soon">Due soon</option><option value="overdue">Overdue</option><option value="completed">Completed</option><option value="paused">Paused</option><option value="cancelled">Cancelled</option></select><PaymentSubmitButton className="payment-status-button">Update</PaymentSubmitButton></form>
          </article>)}
          {!plans.length && !error ? <p className="admin-empty">No payment plans created yet.</p> : null}
        </div>
      </section>

      <section className="admin-panel">
        <div className="admin-panel-header"><div><h2>Reminder sequence placeholders</h2><p>Configure timing, channel, copy, and escalation later. Nothing is hard-coded.</p></div></div>
        <div className="reminder-grid">
          {templates.map((template)=><form key={template.id} action={saveReminderTemplateAction} className="reminder-card"><PaymentSurfaceField/>
            <input type="hidden" name="template_id" value={template.id}/><input name="name" defaultValue={template.name}/><input name="position" type="number" min="1" defaultValue={template.position}/>
            <select name="timing_direction" defaultValue={template.timing_direction}><option value="before">Before due date</option><option value="on">On due date</option><option value="after">After due date</option></select>
            <input name="timing_days" type="number" min="0" defaultValue={template.timing_days}/><select name="channel" defaultValue={template.channel}><option value="placeholder">Placeholder</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option><option value="sms">SMS</option></select>
            <textarea name="message_template" rows={4} defaultValue={template.message_template}/><input name="escalation_action" defaultValue={template.escalation_action}/><label className="payment-check"><input name="enabled" type="checkbox" defaultChecked={template.enabled}/> Enabled</label><PaymentSubmitButton className="admin-button secondary">Save placeholder</PaymentSubmitButton>
          </form>)}
        </div>
      </section>

      <section className="admin-panel">
        <div className="admin-panel-header"><div><h2>Recent payment records</h2><p>Edit or delete an entry when a payment was recorded incorrectly. Totals recalculate automatically.</p></div></div>
        <div className="admin-list">
          {records.slice(0,20).map((record)=>{
            const plan = planById.get(record.payment_plan_id);
            return (
              <div key={record.id} className="admin-list-row compact payment-record-row">
                <PaymentRecordActions record={record} />
                {plan ? <span className="payment-record-client">{plan.client_name} · {plan.property_title}</span> : null}
              </div>
            );
          })}
          {!records.length && !error ? <p className="admin-empty">No payments recorded yet.</p> : null}
        </div>
      </section>

      <section className="admin-panel">
        <div className="admin-panel-header"><div><h2>Failed reminder attempts</h2><p>Only explicit provider failures are eligible for a manual retry. Unknown delivery outcomes remain closed.</p></div></div>
        <div className="admin-list">
          {failedAttempts.map((attempt) => {
            const plan = planById.get(attempt.payment_plan_id);
            return <div key={attempt.id} className="admin-list-row compact payment-record-row">
              <span>{plan ? `${plan.client_name} · ${plan.property_title}` : "Installment plan"} · {attempt.scheduled_for}</span>
              {attempt.error_message ? <span>{attempt.error_message}</span> : null}
              {attempt.retry_block_reason ? <span role="status">{attempt.retry_block_reason}</span> : <form action={retryReminderAttemptAction}><PaymentSurfaceField/><input type="hidden" name="payment_plan_id" value={attempt.payment_plan_id}/><input type="hidden" name="reminder_attempt_id" value={attempt.id}/><PaymentSubmitButton className="admin-button secondary">Retry failed reminder</PaymentSubmitButton></form>}
            </div>;
          })}
          {!failedAttempts.length ? <p className="admin-empty">No explicit failed reminder attempts.</p> : null}
        </div>
      </section>
    </div>
  );
}
