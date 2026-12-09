import { attentionPage, listOverdueInstallments } from "@/lib/real-estate-attention";
import { requireRealEstateAccess } from "@/lib/real-estate-access";
import { realEstateWorkspacePaths } from "@/lib/real-estate-workspace";
import PaymentSurfaceField from "@/components/real-estate/PaymentSurfaceField";
import { resolveAdminOrganizationScope } from "@/lib/admin-organization-scope";
import Link from "next/link";
import { getPaymentPlans, formatNaira } from "@/lib/limitless-payments";
import { getProperties } from "@/lib/limitless-data";
import { getInstallmentReminderCounts } from "@/lib/installment-reminder-counts";
import { getCampaignAudienceLeads } from "@/lib/lead-profile-service";
import { createPaymentPlanAction, recordPaymentAction, updatePlanStatusAction } from "@/app/dashboard/limitless/payments/actions";
import ContactPicker from "@/components/admin/ContactPicker";
import PaymentSubmitButton from "@/app/dashboard/limitless/payments/PaymentSubmitButton";
import "@/app/dashboard/limitless/payments/payments.css";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 10;

export default async function InstallmentsPage({ searchParams, surface="dashboard" }: { searchParams?: Promise<{ success?: string; page?: string; attention?: string }>; surface?:"dashboard"|"portal" }) {
  const scope = surface === "portal" ? await requireRealEstateAccess("payments.read","portal") : await resolveAdminOrganizationScope();
  const { organizationId } = scope;
  const paths=realEstateWorkspacePaths(surface);
  const params = searchParams ? await searchParams : {};
  const overdueOnly = params.attention === "overdue";
  const page = attentionPage(params.page);
  const [plans, properties, contacts, reminderCounts, overdue] = await Promise.all([
    overdueOnly ? Promise.resolve([]) : getPaymentPlans(organizationId, 250),
    getProperties(200, organizationId),
    getCampaignAudienceLeads(organizationId, 1000),
    overdueOnly ? Promise.resolve(null) : getInstallmentReminderCounts(organizationId).catch(() => null),
    overdueOnly ? listOverdueInstallments(organizationId, page, PAGE_SIZE).catch(() => null) : null,
  ]);

  const totalAgreed = plans.reduce((s, p) => s + Number(p.agreed_price || 0), 0);
  const totalPaid = plans.reduce((s, p) => s + Number(p.total_paid || 0), 0);
  const outstanding = plans.reduce((s, p) => s + Number(p.outstanding_balance || 0), 0);

  const listCount = overdueOnly ? overdue?.count ?? 0 : plans.length;
  const pageCount = Math.max(1, Math.ceil(listCount / PAGE_SIZE));
  const requestedPage = Number.parseInt(params.page || "1", 10);
  const currentPage = overdueOnly ? page : Number.isFinite(requestedPage)
    ? Math.min(pageCount, Math.max(1, requestedPage))
    : 1;
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const visiblePlans = overdueOnly ? overdue?.rows ?? [] : plans.slice(pageStart, pageStart + PAGE_SIZE);
  const firstVisible = visiblePlans.length ? pageStart + 1 : 0;
  const lastVisible = visiblePlans.length ? pageStart + visiblePlans.length : 0;
  const pageHref = (number: number) => `?${overdueOnly ? "attention=overdue&" : ""}page=${number}${overdueOnly ? "#installment-list" : ""}`;

  return <div className="admin-page payment-page real-estate-page">
    <div className="admin-page-header">
      <div><p className="admin-kicker">{scope.name}</p><h1>Installment Client Management</h1><p>Manage every installment client, record payments, update status, and control reminder cadence.</p></div>
      <div className="admin-page-actions"><a href="#add-installment-client" className="admin-button">+ Add new installment client</a><Link href={paths.payments} className="admin-button secondary">← Payments overview</Link></div>
    </div>

    {params.success === "installment-created" && (
      <div className="payment-success-banner" role="status" aria-live="polite">
        <span className="payment-success-icon" aria-hidden="true">✓</span>
        <div><strong>Installment created successfully</strong><span>The installment plan has been saved and is now visible in the Installment clients list below.</span></div>
      </div>
    )}

    <section className="admin-panel installment-create-panel" id="add-installment-client">
      <div className="admin-panel-header">
        <div><h2>Add new installment client</h2><p>Select an existing Lead/contact to avoid re-entering their details, or create a new contact from the Leads directory first.</p></div>
      </div>
      <form action={createPaymentPlanAction} className="payment-form"><PaymentSurfaceField/>
        <ContactPicker contacts={contacts} />
        <select name="property_id"><option value="">Select property</option>{properties.map((property)=><option key={property.id} value={property.id}>{property.title}</option>)}</select>
        <input name="property_title" placeholder="Property title" required />
        <input name="agreed_price" type="number" min="0.01" step="0.01" placeholder="Agreed price (₦)" required />
        <label>Amount paid so far<input name="amount_paid" type="number" min="0" step="0.01" placeholder="0" defaultValue="0" /></label>
        <input name="installment_amount" type="number" min="0.01" step="0.01" placeholder="Installment amount (₦)" required />
        <select name="frequency" defaultValue="biweekly"><option value="biweekly">Bi-weekly</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select>
        <label>Next due date<input name="next_due_date" type="date" required /></label>
        <label>Final due date<input name="final_due_date" type="date" /></label>
        <div className="payment-reminder-schedule-card">
          <strong>First reminder</strong>
          <span>Derived from the next due date at 19:30 Africa/Lagos. Before/on/after timing is controlled by the saved reminder template.</span>
        </div>
        <input type="hidden" name="first_reminder_mode" value="due_date" />
        {surface==="portal" ? <><label>Handover contact name<input name="handover_agent_name" required/></label><label>Handover WhatsApp<input name="handover_agent_phone" type="tel" required/></label></> : <><input type="hidden" name="handover_agent_name" value="Limitless Realty Handover"/><input type="hidden" name="handover_agent_phone" value="2348127753308"/><div className="payment-handover-card"><strong>Assigned agent</strong><span>Limitless Realty Handover</span><small>WhatsApp: 2348127753308</small></div></>}

        <textarea name="notes" placeholder="Notes" rows={3} />
        <label className="payment-check"><input name="reminders_enabled" type="checkbox" defaultChecked={surface!=="portal"} /> Enable reminders</label>
        <PaymentSubmitButton>Create installment plan</PaymentSubmitButton>
      </form>
    </section>

    {!overdueOnly ? <div className="admin-metric-grid">
      <article className="admin-metric-card"><p>Clients</p><strong>{plans.length}</strong><span>Installment plans</span></article>
      <Link href={`${paths.payments}#reminder-status`} className="admin-metric-card"><p>Active reminder plans</p><strong>{reminderCounts?.activePlans ?? "—"}</strong><span>{reminderCounts ? "Enabled installment plans with an outstanding balance" : "Reminder counts unavailable. Open Payments to retry."}</span></Link>
      <article className="admin-metric-card"><p>Agreed revenue</p><strong>{formatNaira(totalAgreed)}</strong><span>Total contract value</span></article>
      <article className="admin-metric-card"><p>Collected</p><strong>{formatNaira(totalPaid)}</strong><span>Recorded payments</span></article>
      <article className="admin-metric-card"><p>Outstanding</p><strong>{formatNaira(outstanding)}</strong><span>Still collectible</span></article>
    </div> : null}

    <section className="admin-panel" id="installment-list">
      <div className="admin-panel-header">
        <div>
          <h2>{overdueOnly ? "Overdue installments" : "Installment clients"} <span className="payment-count-badge">{overdueOnly && !overdue ? "—" : listCount}</span></h2>
          {overdueOnly ? <Link href={`${paths.payments}/installments#installment-list`}>All installment clients</Link> : null}
          <p>Each client stays compact until you open their details. Select a client to manage cadence, status, or payments.</p>
        </div>
        {visiblePlans.length > 0 && <span className="payment-list-range">Showing {firstVisible}–{lastVisible} of {listCount}</span>}
      </div>

      <div className="payment-plan-list">
        {visiblePlans.map((plan, index) => {
          const isNewest = !overdueOnly && currentPage === 1 && index === 0;
          return <details key={plan.id} className={"payment-plan-card" + (isNewest ? " payment-plan-card-new" : "")}>
            <summary className="payment-plan-summary">
              <div className="payment-plan-summary-main">
                <strong>{plan.client_name}</strong>
                <span>{plan.property_title} · {plan.client_phone}</span>
              </div>
              <div className="payment-plan-summary-amount">
                <span>Outstanding</span>
                <b>{formatNaira(plan.outstanding_balance)}</b>
              </div>
              {isNewest && <span className="payment-new-badge">New</span>}
              <span className="payment-plan-chevron" aria-hidden="true">⌄</span>
            </summary>

            <div className="payment-plan-details">
              <div className="payment-figures">
                <span>Agreed <b>{formatNaira(plan.agreed_price)}</b></span>
                <span>Paid <b>{formatNaira(plan.total_paid)}</b></span>
                <span>Outstanding <b>{formatNaira(plan.outstanding_balance)}</b></span>
              </div>

              <div className="payment-meta">
                <span>Type: {plan.payment_type === "outright" ? "Outright" : "Installment"}</span>
                <span>Cadence: {plan.frequency || "biweekly"}</span>
                <span>Start date: {plan.start_at ? new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(new Date(plan.start_at)) : "Not set"}</span>
                <span>End date: {plan.end_at ? new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(new Date(plan.end_at)) : "Not set"}</span>
                <span>Reminders: {plan.reminders_enabled ? "Active" : "Stopped"}</span>
                {plan.notes ? <span>Notes: {plan.notes}</span> : null}
              </div>

              <div className="payment-plan-actions">
                <form action={updatePlanStatusAction} className="payment-status-form"><PaymentSurfaceField/>
                  <input type="hidden" name="payment_plan_id" value={plan.id}/>
                  <input type="hidden" name="status" value={plan.status}/>
                  <select name="frequency" defaultValue={plan.frequency || "biweekly"}><option value="weekly">Weekly</option><option value="biweekly">Bi-weekly</option><option value="monthly">Monthly</option></select>
                  <PaymentSubmitButton className="payment-status-button">Set cadence</PaymentSubmitButton>
                </form>

                <form action={updatePlanStatusAction} className="payment-status-form"><PaymentSurfaceField/>
                  <input type="hidden" name="payment_plan_id" value={plan.id}/>
                  <select name="status" defaultValue={plan.status}><option value="active">Active</option><option value="due_soon">Due soon</option><option value="overdue">Overdue</option><option value="completed">Completed</option><option value="paused">Paused</option><option value="cancelled">Cancelled</option></select>
                  <PaymentSubmitButton className="payment-status-button">Update</PaymentSubmitButton>
                </form>
              </div>

              <details className="payment-record-details">
                <summary>Record payment</summary>
                <form action={recordPaymentAction} className="payment-form"><PaymentSurfaceField/>
                  <input type="hidden" name="payment_plan_id" value={plan.id}/>
                  <input name="amount" type="number" min="1" placeholder="Amount paid (₦)" required/>
                  <input name="payment_date" type="date" defaultValue={new Date().toISOString().slice(0,10)} required/>
                  <select name="payment_method"><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="card">Card</option><option value="other">Other</option></select>
                  <input name="payment_reference" placeholder="Payment reference"/>
                  <textarea name="notes" rows={2} placeholder="Payment notes"/>
                  <PaymentSubmitButton>Save payment</PaymentSubmitButton>
                </form>
              </details>
            </div>
          </details>
        })}
        {overdueOnly && !overdue ? <p className="admin-empty" role="alert">Overdue installments are temporarily unavailable.</p> : !visiblePlans.length ? <p className="admin-empty">{overdueOnly ? "No overdue installments on this page." : "No installment clients found."}</p> : null}
      </div>

      {(listCount > PAGE_SIZE || currentPage > 1) && (
        <nav className="payment-pagination" aria-label="Installment client pages">
          {currentPage > 1 ? <Link href={pageHref(currentPage - 1)} className="payment-pagination-button">← Previous</Link> : <span className="payment-pagination-button disabled">← Previous</span>}
          <span className="payment-pagination-current">Page {currentPage} of {pageCount}</span>
          {currentPage < pageCount ? <Link href={pageHref(currentPage + 1)} className="payment-pagination-button">Next →</Link> : <span className="payment-pagination-button disabled">Next →</span>}
        </nav>
      )}
    </section>
  </div>;
}
