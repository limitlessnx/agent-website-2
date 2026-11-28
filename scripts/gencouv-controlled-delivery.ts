import assert from 'node:assert/strict';
import { createAdminClient } from '../lib/supabase/admin';
import { sendGencouvBatch } from '../lib/gencouv-send';
import { readGencouvBrevoReadiness, gencouvBrevoTestRecipients } from '../lib/gencouv-brevo-readiness';
import { reconcileBrevoBatch } from '../lib/gencouv-brevo-reconcile';

const organization = '05737e03-f8f0-4202-8e9b-0a8982a1091c';
const recipient = 'newtinoski@gmail.com';
const cases = [
  { sender: 'gencouvtradings@mailgyk.com', campaign: 'fd329416-d6de-4954-9d97-2783172543f2', request: 'b26a5b33-fbec-4251-aa72-bfb1e57b8a16' },
  { sender: 'gencouvinfo@mailyxz.com', campaign: '2e678aad-aec1-47d2-83cd-107f34c095c0', request: 'c6c52b37-eb78-43e4-880e-8ef4be94bb16' },
];

// Fixed identities make repeated invocations return the same reserved sends.
export async function runControlledDelivery() {
  assert.equal(process.env.GENCOUV_BREVO_DELIVERY_VERIFIED, 'false');
  assert.deepEqual(gencouvBrevoTestRecipients(), [recipient]);
  const db = createAdminClient();
  const readiness = await readGencouvBrevoReadiness(db, organization);
  assert.ok(readiness.testOnly && readiness.sendingAvailable, readiness.note);
  for (const item of cases) assert.ok(readiness.verifiedSenders.includes(item.sender), 'Approved sender unavailable');
  const contacts = await db.from('crm_customers').select('id').eq('organization_id', organization).ilike('email', recipient).limit(2);
  if (contacts.error) throw contacts.error;
  assert.equal(contacts.data?.length, 1, 'Exactly one existing authorized contact required');
  const contact = contacts.data![0];
  for (const item of cases) {
    const domain = item.sender.split('@')[1];
    const subject = 'Gencouv controlled Brevo delivery test - ' + domain;
    const text = 'Hello [Name],\n\nThis is the production email delivery test you authorized for Gencouv. This message verifies sending through ' + domain + ', personalization, and delivery tracking.\n\nGencouv Capital';
    const existing = await db.from('gencouv_bulk_campaigns').select('id').eq('organization_id', organization).eq('id', item.campaign).maybeSingle();
    if (existing.error) throw existing.error;
    if (!existing.data) {
      const created = await db.from('gencouv_bulk_campaigns').insert({
        id: item.campaign, organization_id: organization, from_email: item.sender,
        subject, text_body: text, consent_confirmed_by: 'authorized-release-verification',
        consent_basis: 'Account owner explicitly authorized two controlled production emails to their test inbox.',
      });
      if (created.error) throw created.error;
    }
    const result = await sendGencouvBatch(db, organization, 'authorized-release-verification', {
      provider: 'brevo', request_id: item.request, campaign_id: item.campaign,
      mode: 'one_time', from: item.sender, subject, text, contact_ids: [contact.id],
      confirmed: true, consent_confirmed: true,
    });
    console.log(JSON.stringify({ domain, batchId: result.batch_id, status: result.status, replayed: result.replayed }));
    const batch = await db.from('gencouv_send_batches').select('id,from_email,submitted_at').eq('organization_id', organization).eq('id', result.batch_id).single();
    const messages = await db.from('gencouv_email_messages').select('id,recipient_email,provider_email_id,provider').eq('organization_id', organization).eq('send_batch_id', result.batch_id);
    if (batch.error) throw batch.error;
    if (messages.error) throw messages.error;
    try {
      const reconciled = await reconcileBrevoBatch(db, organization, batch.data, messages.data, AbortSignal.timeout(20000));
      console.log(JSON.stringify({ domain, ...reconciled }));
    } catch (error) {
      console.log(JSON.stringify({ domain, reconciliationPending: true, error: error instanceof Error ? error.message : "Unspecified reconciliation failure" }));
    }
  }
}
