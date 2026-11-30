import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const triggerTask = await readFile(new URL("../src/trigger/maia-runtime.ts", import.meta.url), "utf8");
const runtimeStore = await readFile(new URL("../lib/ai/maia-trigger-runtime.ts", import.meta.url), "utf8");
const maiaRuntime = await readFile(new URL("../lib/ai/maia-runtime.ts", import.meta.url), "utf8");
const limitlessRuntime = await readFile(new URL("../lib/ai/limitless-realty-maia.ts", import.meta.url), "utf8");
const whatsappWebhook = await readFile(new URL("../app/api/whatsapp/webhook/route.ts", import.meta.url), "utf8");
const whatsappDelivery = await readFile(new URL("../lib/whatsapp-delivery.ts", import.meta.url), "utf8");
const whatsappIntegration = await readFile(new URL("../lib/whatsapp-integration.ts", import.meta.url), "utf8");
const whatsappReadinessRoute = await readFile(new URL("../app/api/integrations/whatsapp/readiness/route.ts", import.meta.url), "utf8");
const whatsappConfigureRoute = await readFile(new URL("../app/api/integrations/whatsapp/configure/route.ts", import.meta.url), "utf8");
const maiaCutoverReadiness = await readFile(new URL("../lib/maia-cutover-readiness.ts", import.meta.url), "utf8");
const maiaCutoverRoute = await readFile(new URL("../app/api/maia/cutover/readiness/route.ts", import.meta.url), "utf8");
const whatsappActivationRoute = await readFile(new URL("../app/api/integrations/whatsapp/activate/route.ts", import.meta.url), "utf8");
const limitlessConnectionsPage = await readFile(new URL("../app/dashboard/limitless/integrations/page.tsx", import.meta.url), "utf8");
const whatsappIntegrationPanel = await readFile(new URL("../components/integrations/WhatsAppIntegrationPanel.tsx", import.meta.url), "utf8");

test("Maia Trigger runtime validates tenant context before execution", () => { // CI recheck
  assert.match(triggerTask, /validateMaiaTenantContext\(payload\)/);
  assert.match(runtimeStore, /\.eq\("organization_id", payload\.organizationId\)/);
  assert.match(runtimeStore, /Maia agent is not assigned to this organization/);
});

test("Maia Trigger runtime is idempotent and conversation-serialized", () => {
  assert.match(runtimeStore, /maia_inbound_events/);
  assert.match(runtimeStore, /external_event_id/);
  assert.match(triggerTask, /duplicate/);
  assert.match(runtimeStore, /claim_maia_conversation_lock/);
  assert.match(runtimeStore, /release_maia_conversation_lock/);
});

test("Maia Trigger does not retry deterministic OpenAI 4xx failures", () => {
  assert.match(triggerTask, /AbortTaskRunError/);
  assert.ok(triggerTask.includes("OpenAI request failed \\(4\\d\\d\\)"));
  assert.match(triggerTask, /catchError:/);
});

test("Maia Trigger persists Limitless Realty opt-out and suppresses the reply", () => {
  assert.match(triggerTask, /stopIntent/);
  assert.match(triggerTask, /\.eq\("organization_id", payload\.organizationId\)/);
  assert.match(triggerTask, /\.in\("phone", phoneVariants\)/);
  assert.match(triggerTask, /admin\.rpc\("record_limitless_maia_opt_out"/);
  assert.match(triggerTask, /customer_opted_out/);
  assert.match(triggerTask, /suppressedReply: true/);
  assert.match(triggerTask, /markMaiaInboundCompleted\(eventId\)/);
});

test("Maia Trigger runtime reuses active conversation memory", () => {
  assert.match(maiaRuntime, /external_conversation_id/);
  assert.match(maiaRuntime, /\.eq\("status", "active"\)/);
  assert.match(maiaRuntime, /if \(existing\) return existing/);
});

test("Limitless Maia follow-ups use the established follow_ups scheduler", () => {
  const followupBlock = maiaRuntime.slice(maiaRuntime.indexOf('name: "create_followup_task"'), maiaRuntime.indexOf('name: "upsert_lead"'));
  assert.match(followupBlock, /ctx\.organizationId === "b15f21b4-5697-4d21-9421-8a34eae3476d"/);
  assert.match(followupBlock, /canonical tenant\/customer\/property sequence identity and explicit consent/);
  assert.match(followupBlock, /throw new Error\("Limitless Maia follow-ups require/);
  assert.doesNotMatch(followupBlock, /\.from\("crm_tasks"\)\.insert/);
  assert.match(limitlessRuntime, /\.from\("follow_ups"\)\.insert/);
  assert.match(limitlessRuntime, /channel: "whatsapp"/);
  assert.match(limitlessRuntime, /agent_key: "maia"/);
});

test("Legacy Limitless Maia lead access remains tenant-scoped", () => {
  assert.match(limitlessRuntime, /\.eq\("organization_id", args\.organizationId\)/);
  assert.match(limitlessRuntime, /\.in\("phone", phoneVariants\)/);
  assert.match(limitlessRuntime, /\.eq\("id", args\.leadId\)/);
  assert.match(limitlessRuntime, /organization_id: args\.organizationId/);
});

test("30-day property follow-up stages reuse one tenant-scoped lead", () => {
  const sequence = limitlessRuntime.slice(
    limitlessRuntime.indexOf("export async function queueLimitlessPropertyFollowupSequence"),
    limitlessRuntime.indexOf("export function shouldHandoff"),
  );
  assert.match(sequence, /let existingLead:/);
  assert.match(sequence, /\.eq\("organization_id", args\.organizationId\)/);
  assert.match(sequence, /\.in\("phone", phoneVariants\)/);
  assert.match(sequence, /const leadId = existingLead\?\.id/);
  assert.match(sequence, /LIMITLESS_FOLLOWUP_STAGES/);
  assert.match(sequence, /admin\.rpc\("create_limitless_maia_followup_sequence"/);
  assert.match(sequence, /p_organization_id: args\.organizationId/);
  assert.match(sequence, /p_lead_id: leadId/);
});

test("Stale Maia follow-ups require confirmed cancellation before skipping delivery", async () => {
  const apiRoute = await readFile(new URL("../app/api/limitless/maia/followups/route.ts", import.meta.url), "utf8");
  const triggerOrchestrator = await readFile(new URL("../src/trigger/system-orchestrator.ts", import.meta.url), "utf8");
  assert.match(apiRoute, /claim_limitless_maia_followup_step/);
  assert.match(apiRoute, /\.in\("status", \["pending", "scheduled", "queued", "processing", "paused"\]\)/);
  assert.match(apiRoute, /\.is\("send_authorized_at", null\)/);
  assert.match(apiRoute, /status: "cancelled", control_reason: "customer_opted_out"/);
  assert.match(triggerOrchestrator, /const cancellation = await admin\.from\("follow_ups"\)/);
  assert.match(triggerOrchestrator, /\.eq\("status", "processing"\)\.select\("id"\)\.maybeSingle\(\)/);
  assert.match(triggerOrchestrator, /if \(cancellation\.error\) throw cancellation\.error/);
  assert.match(triggerOrchestrator, /if \(!cancellation\.data\) throw new Error\("Could not confirm cancellation of the stale follow-up\."/);
});

test("Phase 3 does not send WhatsApp directly from the Trigger task", () => {
  assert.doesNotMatch(triggerTask, /graph\.facebook\.com|whatsapp.*send|N8N|n8n/i);
});


test("Phase 4 routes inbound Meta WhatsApp events into Trigger.dev", () => {
  assert.match(whatsappWebhook, /maia-process-inbound-message/);
  assert.match(whatsappWebhook, /externalEventId: messageId/);
  assert.match(whatsappWebhook, /organization_agent_selections/);
  assert.match(whatsappWebhook, /phone_number_id/);
});

test("Phase 4 sends WhatsApp replies from Trigger instead of n8n", () => {
  assert.match(triggerTask, /dispatchMaiaOutboundMessage/);
  assert.match(limitlessRuntime, /trigger-dev-meta-cloud-api/);
  assert.doesNotMatch(limitlessRuntime, /N8N|n8n/);
});

test("WhatsApp delivery resolves credentials per tenant and scopes property media", async () => {
  const credentialResolver = await readFile(new URL("../lib/whatsapp-credentials.ts", import.meta.url), "utf8");
  assert.match(whatsappDelivery, /resolveTenantWhatsAppCredentials/);
  assert.match(credentialResolver, /get_organization_integration_credentials/);
  assert.match(credentialResolver, /p_organization_id: organizationId/);
  assert.match(whatsappDelivery, /organizationId/);
  assert.match(whatsappDelivery, /properties\?organization_id=eq/);
  assert.match(credentialResolver, /tenant_vault/);
});


test("Phase 5 exposes a tenant-aware WhatsApp live-cutover gate", () => {
  assert.match(whatsappReadinessRoute, /checkWhatsAppReadiness/);
  assert.match(whatsappReadinessRoute, /getClientSession/);
  assert.match(whatsappIntegration, /readyForCutover/);
  assert.match(whatsappIntegration, /webhook_signature/);
  assert.match(whatsappIntegration, /verify_token/);
  assert.match(whatsappIntegration, /trigger_runtime/);
});

test("Phase 5 stores WhatsApp credentials per organization without returning secrets", () => {
  assert.match(whatsappConfigureRoute, /saveWhatsAppCredentials/);
  assert.match(whatsappConfigureRoute, /Owner access is required/);
  assert.match(whatsappIntegration, /store_organization_integration_credentials/);
  assert.match(whatsappIntegration, /p_organization_id: input\.organizationId/);
  assert.doesNotMatch(whatsappConfigureRoute, /accessToken:\s*accessToken/);
});

test("Phase 5 verifies the configured Meta phone number before cutover", () => {
  assert.match(whatsappIntegration, /display_phone_number,verified_name,quality_rating,status/);
  assert.match(whatsappIntegration, /Meta accepted the configured phone number credentials/);
  assert.match(whatsappIntegration, /legacy_env/);
  assert.match(whatsappIntegration, /tenant_vault/);
});


test("Phase 6 exposes a hard live-traffic cutover gate", () => {
  assert.match(maiaCutoverRoute, /checkMaiaLiveCutoverReadiness/);
  assert.match(maiaCutoverRoute, /cutoverMode/);
  assert.match(maiaCutoverReadiness, /readyForLiveTraffic/);
  assert.match(maiaCutoverReadiness, /hardGateKeys/);
});

test("Phase 6 verifies Maia operating dependencies before live traffic", () => {
  assert.match(maiaCutoverReadiness, /knowledge_collections/);
  assert.match(maiaCutoverReadiness, /knowledge_sources/);
  assert.match(maiaCutoverReadiness, /organization_follow_up_policies/);
  assert.match(maiaCutoverReadiness, /payment_plans/);
  assert.match(maiaCutoverReadiness, /reminder_templates/);
  assert.match(maiaCutoverReadiness, /whatsapp_meta_phone/);
});


test("Phase 6 exposes WhatsApp credential setup inside the Limitless Realty dashboard", () => {
  assert.match(limitlessConnectionsPage, /Limitless Realty · Maia/);
  assert.match(limitlessConnectionsPage, /WhatsAppIntegrationPanel/);
  assert.match(whatsappIntegrationPanel, /WhatsApp Phone Number ID/);
  assert.match(whatsappIntegrationPanel, /Permanent Access Token/);
  assert.match(whatsappIntegrationPanel, /WhatsApp Business Account ID/);
  assert.match(whatsappIntegrationPanel, /Save & verify/);
});

test("Phase 6 activation is gated by readiness and tenant-scoped", () => {
  assert.match(whatsappActivationRoute, /checkMaiaLiveCutoverReadiness/);
  assert.match(whatsappActivationRoute, /readyForLiveTraffic/);
  assert.match(whatsappActivationRoute, /maia_active: true/);
  assert.match(whatsappActivationRoute, /Owner access is required/);
  assert.match(whatsappWebhook, /config\.maia_active === true/);
});

test("Tenant WhatsApp UI never renders stored access tokens", () => {
  assert.doesNotMatch(limitlessConnectionsPage, /access_token/);
  assert.doesNotMatch(whatsappIntegrationPanel, /defaultValue=.*accessToken/);
  assert.match(whatsappIntegrationPanel, /type="password"/);
});


test("Agent management maps UI active status to the database published lifecycle", async () => {
  const management = await readFile(new URL("../lib/agent-management.ts", import.meta.url), "utf8");
  assert.ok(management.includes('requestedStatus === "active" ? "published" : requestedStatus'));
  assert.ok(management.includes('status: agent.status === "published" ? "active" : agent.status'));
});

test("Dedicated Maia webhook routing supports tenant-specific Maia slugs without crossing organizations", () => {
  assert.match(whatsappWebhook, /\.eq\("organization_id", organizationId\)/);
  assert.match(whatsappWebhook, /candidate\.slug === "maia"/);
  assert.match(whatsappWebhook, /candidate\.slug \|\| ""\)\.startsWith\("maia-"\)/);
  assert.match(whatsappWebhook, /\.eq\("status", "published"\)/);
});

test("Maia cutover readiness recognizes tenant-specific Maia slugs", () => {
  assert.match(maiaCutoverReadiness, /eligibleAgents\.find\(\(agent\) => String\(agent\.slug \|\| ""\)\.toLowerCase\(\)\.startsWith\("maia-"\)\)/);
  assert.match(maiaCutoverReadiness, /\.eq\("organization_id", organizationId\)/);
});


test("Maia parallelizes independent tenant context reads and records timing", () => {
  assert.match(maiaRuntime, /const \[agent, profile\] = await Promise\.all/);
  assert.match(maiaRuntime, /const \[session, model, business, \{ data: runtimeOrganization \}\] = await Promise\.all/);
  assert.match(maiaRuntime, /\.eq\("session_id", session\.id\)\.eq\("organization_id", input\.organizationId\)\.eq\("agent_id", input\.agentId\)/);
  assert.match(maiaRuntime, /timing: \{ identityMs, contextMs, preparationMs, modelMs, toolMs \}/);
  assert.match(maiaRuntime, /if \(!profile\.enabled\) throw/);
  assert.match(maiaRuntime, /preflightChargeableFluxAi/);
});


test("Maia greeting routing is conservative and respects assigned models", () => {
  const expression = maiaRuntime.match(/export function isMaiaSimpleGreeting\(message: string\): boolean \{\s*return (\/[^\n]+\/i)\.test\(message\.trim\(\)\);/);
  assert.ok(expression);
  const greeting = new RegExp(expression[1].slice(1,-2), "i");
  for (const message of ["Hello", "hi!", "Good morning"]) assert.ok(greeting.test(message));
  for (const message of ["Hello, send pictures", "yes", "thanks", "good morning, book an inspection", "hi\nproperty details"]) assert.ok(!greeting.test(message));
  assert.match(maiaRuntime, /profile\.model_strategy !== "reasoning"/);
  assert.match(maiaRuntime, /const fast = usable\.filter/);
  assert.match(maiaRuntime, /routingCategory:/);
});


test("Maia typing indicator is tenant-scoped and follows suppression checks", () => {
  assert.match(whatsappDelivery, /export async function sendMaiaWhatsAppTypingIndicator/);
  assert.match(whatsappDelivery, /typing_indicator: \{ type: "text" \}/);
  assert.match(whatsappDelivery, /signal: AbortSignal\.timeout\(1500\)/);
  const index = triggerTask.indexOf("const typingSignal =");
  assert.ok(index > triggerTask.indexOf("human_handoff_active"));
  assert.ok(index > triggerTask.indexOf("customer_opted_out"));
  assert.ok(index < triggerTask.indexOf("const result = await runMaia"));
  assert.match(triggerTask, /sendMaiaWhatsAppTypingIndicator\(payload\.organizationId, payload\.externalEventId\)\.catch/);
});


test("Maia V3 avoids greeting-only catalog retrieval and parallelizes model selection", () => {
  assert.match(triggerTask, /isLimitlessRealty && !isMaiaSimpleGreeting\(effectiveMessage\) \? await searchLimitlessProperties\(effectiveMessage, payload\.organizationId\)/);
  assert.match(maiaRuntime, /const \[session, model, business, \{ data: runtimeOrganization \}\] = await Promise\.all\(\[\s*createSession\(input\),\s*chooseModel\(input\.organizationId, profile, input\.message\),\s*loadBusinessContext\(input\.organizationId\),/);
  assert.match(maiaRuntime, /Do not repeat successful side-effect actions/);
  assert.match(maiaRuntime, /unless a policy requires a fresh check/);
  assert.match(maiaRuntime, /preflightChargeableFluxAi/);
});


test("Xposure booking policy resolves future dates and does not request photography duration", () => {
  assert.match(maiaRuntime, /runtimeOrganization\?\.slug === "xposure" \? \x60XPOSURE BOOKING POLICY/);
  assert.match(maiaRuntime, /timeZone: "Africa\/Lagos", dateStyle: "full"/);
  assert.match(maiaRuntime, /Never ask for a year when the date can be resolved/);
  assert.match(maiaRuntime, /never suggest a past date/);
  assert.match(maiaRuntime, /Only ask duration for studio rental/);
  assert.match(maiaRuntime, /For photography availability omit durationMinutes and endAt/);
});
