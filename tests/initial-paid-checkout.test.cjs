/* eslint-disable @typescript-eslint/no-require-imports */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const org='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002',checkout='30000000-0000-4000-8000-000000000001';
const migration=fs.readFileSync('supabase/migrations/20261128203626_initial_paid_checkout_activation.sql','utf8');
const proof={status:'successful',tx_ref:'synthetic-tx',currency:'NGN',amount:50000,customer_email:'owner@example.test',provider_subscription_id:'provider-123',provider_transaction_id:'txn-123',provider_customer_id:'customer-123',plan_id:'20000000-0000-4000-8000-000000000001',plan_code:'basic',monthly_credits:2500,payment_plan_id:'174805'};
async function fixture(t){
 const db=new PGlite();t.after(()=>db.close());await db.exec(fs.readFileSync('tests/fixtures/initial-checkout.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/migrations/20260908114525_restrict_flux_credit_rpc_grants.sql','utf8').split('create or replace function public.prevent_flux_credit_ledger_mutation')[0]);
 const source=fs.readFileSync('supabase/migrations/20260927090355_g1_flux_commercial_control_plane.sql','utf8');await db.exec(source.split('create or replace function public.sync_flux_credit_threshold_notification')[0]);
 await db.exec(fs.readFileSync("supabase/migrations/20260927091057_g1_flux_subscription_plan_code_fix.sql","utf8"));
 await db.exec(migration);
 return {db,activate:async(input=proof,organization=org,id=checkout)=>(await db.query('select activate_initial_flutterwave_checkout($1,$2,$3) as result',[id,organization,JSON.stringify(input)])).rows[0].result};
}
test('a free workspace can purchase directly without first creating a trial',async t=>{
 const {db,activate}=await fixture(t);const result=await activate();assert.equal(result.upgraded,true);assert.equal(result.alreadyApplied,false);
 const sub=(await db.query('select * from organization_subscriptions')).rows[0];assert.equal(sub.status,'active');assert.equal(sub.provider_subscription_id,'provider-123');assert.equal(sub.trial_ends_at,null);
 assert.equal((await db.query('select balance from flux_credit_wallets')).rows[0].balance,2500);assert.equal((await db.query('select status from checkout_sessions')).rows[0].status,'successful');
});
test('trial conversion preserves subscription identity and does not allocate twice on replay',async t=>{
 const {db,activate}=await fixture(t);await db.query("insert into organization_subscriptions(id,organization_id,plan_id,status,trial_ends_at,metadata) values($1,$2,$3,'trialing',now()+interval '3 days','{\"trial_type\":\"basic_free_trial\"}')",[other,org,proof.plan_id]);
 const first=await activate();assert.equal(first.subscriptionId,other);await db.query('update flux_credit_wallets set balance=2137');const again=await activate();assert.equal(again.alreadyApplied,true);assert.equal(again.subscriptionId,other);assert.equal((await db.query('select balance from flux_credit_wallets')).rows[0].balance,2137);assert.equal((await db.query('select count(*)::int n from organization_subscriptions')).rows[0].n,1);assert.equal((await db.query("select count(*)::int n from audit_logs where action='billing.subscription_activated'")).rows[0].n,1);
});
test('tenant, recipient, transaction, amount and currency mismatches fail before any entitlement change',async t=>{
 const {db,activate}=await fixture(t);
 for(const changed of [{status:'failed'},{tx_ref:'foreign'},{currency:'USD'},{amount:1},{customer_email:'another@example.test'},{payment_plan_id:'wrong'},{provider_subscription_id:''},{provider_transaction_id:''}])await assert.rejects(activate({...proof,...changed}),/match|changed|checkout/i);
 await assert.rejects(activate(proof,other),/organization/);assert.equal((await db.query('select count(*)::int n from organization_subscriptions')).rows[0].n,0);assert.equal((await db.query('select balance from flux_credit_wallets')).rows[0].balance,0);
});
test('an existing paid subscription and its spent balance cannot be overwritten',async t=>{
 const {db,activate}=await fixture(t);await db.query("insert into organization_subscriptions(organization_id,plan_id,status,provider,metadata) values($1,$2,'active','manual','{}')",[org,proof.plan_id]);await db.query('update flux_credit_wallets set balance=1900');await assert.rejects(activate(),/reviewed plan change/);assert.equal((await db.query('select balance from flux_credit_wallets')).rows[0].balance,1900);
});
test('wallet failure rolls back subscription, checkout, credits and audit; a retry activates once',async t=>{
 const {db,activate}=await fixture(t);await db.exec(`create function fail_paid_wallet() returns trigger language plpgsql as $$ begin if current_setting('test.fail_wallet',true)='yes' and new.status='active' then raise exception 'synthetic wallet failure'; end if; return new; end $$;create trigger fail_wallet before insert or update on flux_credit_wallets for each row execute function fail_paid_wallet();set test.fail_wallet='yes';`);
 await assert.rejects(activate(),/synthetic wallet failure/);assert.equal((await db.query('select count(*)::int n from organization_subscriptions')).rows[0].n,0);assert.equal((await db.query('select status from checkout_sessions')).rows[0].status,'pending');assert.equal((await db.query('select count(*)::int n from flux_credit_ledger')).rows[0].n,0);await db.exec("set test.fail_wallet='no'");assert.equal((await activate()).alreadyApplied,false);assert.equal((await activate()).alreadyApplied,true);
});
test('a provider receipt cannot be reused across organizations or different checkouts',async t=>{
 const {db,activate}=await fixture(t);await db.query("insert into organization_subscriptions(organization_id,plan_id,status,provider,provider_subscription_id) values($1,$2,'active','flutterwave','provider-123')",[other,proof.plan_id]);await assert.rejects(activate(),/already belongs/);await db.query('delete from organization_subscriptions where organization_id=$1',[other]);await db.query("insert into checkout_sessions(id,organization_id,provider_transaction_id) values($1,$2,'txn-123')",[other,other]);await assert.rejects(activate(),/already belongs/);
});
test('initial billing periods clamp UTC month boundaries and routine access is service-only',async t=>{
 const {db}=await fixture(t);await db.exec("set timezone='UTC'");for(const [start,end] of [['2028-01-31T23:30:00Z','2028-02-29T23:30:00Z'],['2027-01-31T23:30:00Z','2027-02-28T23:30:00Z'],['2028-03-12T06:30:00Z','2028-04-12T06:30:00Z'],['2028-12-31T23:30:00Z','2029-01-31T23:30:00Z']])assert.equal((await db.query("select ($1::timestamptz+interval '1 month')=$2::timestamptz as valid",[start,end])).rows[0].valid,true);
 const acl=(await db.query("select has_function_privilege('anon','activate_initial_flutterwave_checkout(uuid,uuid,jsonb)','execute') anon,has_function_privilege('authenticated','activate_initial_flutterwave_checkout(uuid,uuid,jsonb)','execute') authenticated,has_function_privilege('service_role','activate_initial_flutterwave_checkout(uuid,uuid,jsonb)','execute') service")).rows[0];assert.equal(acl.anon,false);assert.equal(acl.authenticated,false);assert.equal(acl.service,true);assert.match(migration,/set timezone='UTC'/);
});
