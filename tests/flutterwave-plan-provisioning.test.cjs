/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./helpers/load-typescript.cjs');

function harness() {
  const rows = [
    { id: 'basic', slug: 'whatsapp-ai-starter', recurring_fee: 50000, international: 200 },
    { id: 'plus', slug: 'ai-call-receptionist', recurring_fee: 100000, international: 350 },
    { id: 'business', slug: 'ai-front-desk-suite', recurring_fee: 250000, international: 700 },
  ].map(row => ({ ...row, billing_interval: 'monthly', metadata: { public_catalog: true, international: { recurring_fee: row.international } } }));
  const plans = [];
  let attempts = 0;
  let ambiguous = false;
  const clone = value => structuredClone(value);
  const api = load('lib/payments/flutterwave-plans.ts', {
    '@/lib/supabase-server-rest': { supabaseRest: async (path, options) => {
      if (!options) return clone(rows);
      const params = new URLSearchParams(path.split('?')[1]);
      const row = rows.find(row => 'eq.' + row.id === params.get('id'));
      assert.ok(row);
      const expected = JSON.parse(params.get('metadata').slice(3));
      if (JSON.stringify(expected) !== JSON.stringify(row.metadata)) return [];
      Object.assign(row, JSON.parse(options.body));
      return [clone(row)];
    } },
    '@/lib/payments/flutterwave': { flutterwaveRequest: async (path, options) => {
      if (options?.method === 'POST') {
        attempts++;
        if (ambiguous) throw Error('Synthetic timeout after possible acceptance');
        const input = JSON.parse(options.body);
        const plan = { ...input, id: plans.length + 1, status: 'active', duration: 0 };
        plans.push(plan);
        return { status: 'success', data: clone(plan) };
      }
      if (path.startsWith('/payment-plans?')) return { data: clone(plans), meta: { page_info: { total_pages: 1 } } };
      return { data: clone(plans.find(plan => path.endsWith('/' + plan.id))) };
    } },
  });
  return { api, rows, plans, attempts: () => attempts, ambiguous: () => { ambiguous = true; } };
}

test('six verified monthly mappings are persisted and subsequent provisioning reuses them', async () => {
  const h = harness();
  const results = await h.api.provisionFlutterwaveMonthlyPlans();
  assert.equal(results.length, 6);
  assert.equal(h.attempts(), 6);
  assert.ok(h.rows.every(row => row.metadata.flutterwave_payment_plans.ngn && row.metadata.flutterwave_payment_plans.usd));
  const repeated = await h.api.provisionFlutterwaveMonthlyPlans();
  assert.equal(h.attempts(), 6);
  assert.ok(repeated.every(row => row.reused));
});
test('catalogue mismatch blocks creation without silently changing prices', async () => {
  const h = harness();
  h.rows[0].recurring_fee = 1;
  await assert.rejects(h.api.provisionFlutterwaveMonthlyPlans(), /approved monthly amount/);
  assert.equal(h.attempts(), 0);
});
test('ambiguous provider acceptance holds the claim and prevents a second creation', async () => {
  const h = harness();
  h.ambiguous();
  await assert.rejects(h.api.provisionFlutterwaveMonthlyPlans(), /Synthetic timeout/);
  await assert.rejects(h.api.provisionFlutterwaveMonthlyPlans(), /reconciliation/);
  assert.equal(h.attempts(), 1);
});
test('concurrent provisioning cannot create duplicate provider plans', async () => {
  const h = harness();
  const results = await Promise.allSettled([
    h.api.provisionFlutterwaveMonthlyPlans(),
    h.api.provisionFlutterwaveMonthlyPlans(),
  ]);
  assert.ok(results.some(row => row.status === 'fulfilled'));
  assert.equal(h.plans.length, 6);
  assert.equal(new Set(h.plans.map(plan => plan.name)).size, 6);
});
