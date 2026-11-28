/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const migration = fs.readFileSync('supabase/migrations/20261128151439_atomic_owner_trial_activation.sql','utf8');
const trialSource = fs.readFileSync('supabase/migrations/20260909170206_free_trial_system_v1.sql','utf8');
const original = trialSource.slice(trialSource.indexOf('create or replace function')).split('$function$;')[0] + '$function$;';

const org = '10000000-0000-4000-8000-000000000001';
async function database() {
 const db = new PGlite();
 await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create table organizations(id uuid primary key);
 create table billing_plans(id uuid primary key default gen_random_uuid(),status text,metadata jsonb,slug text,created_at timestamptz default now());
 create table organization_subscriptions(id uuid primary key default gen_random_uuid(), organization_id uuid,plan_id uuid,status text,current_period_start timestamptz,current_period_end timestamptz,trial_ends_at timestamptz,metadata jsonb,created_at timestamptz default now(),updated_at timestamptz default now());
 create table flux_credit_wallets(organization_id uuid primary key,balance integer,status text,metadata jsonb default '{}',monthly_allowance integer,updated_at timestamptz);
 create table flux_credit_ledger(organization_id uuid,wallet_organization_id uuid,transaction_type text,action_key text,credit_delta integer,balance_after integer,source text,customer_value_cents integer,reason text);
 create table audit_logs(organization_id uuid,action text,resource_type text,resource_id text,metadata jsonb);
 insert into organizations values('${org}');
 insert into billing_plans(status,metadata,slug) values('active','{"plan_code":"basic"}','whatsapp-ai-starter');
 create function ensure_flux_credit_wallet(uuid,text,integer,integer,timestamptz,timestamptz) returns flux_credit_wallets language plpgsql as $$
 declare wallet flux_credit_wallets;
 begin insert into flux_credit_wallets(organization_id,balance,status) values($1,$3,'trial') on conflict do nothing;
 select * into wallet from flux_credit_wallets where organization_id=$1; return wallet; end $$;
 create function provision_client_workspace(uuid,text,text,text,text) returns jsonb language sql as $$
 select jsonb_build_object('organization_id','${org}','workspace_mode','free'); $$;
 `);
 await db.exec(original);
 await db.exec(migration);
 return db;
}
test('trial retries allocate one 14-day entitlement and preserve spent credits',async()=>{
 const db=await database();
 try {
  const start=async()=> (await db.query('select start_fluxknight_basic_free_trial($1) as result',[org])).rows[0].result;
  const first=await start();assert.equal(first.started,true);assert.equal(first.credit_limit,250);
  await db.query('update flux_credit_wallets set balance=123');
  const again=await start();assert.equal(again.started,false);assert.equal(again.balance,123);
  const row=(await db.query('select count(*)::int as count,max(trial_ends_at-current_period_start) as duration from organization_subscriptions')).rows[0];
  assert.equal(row.count,1);assert.match(row.duration,/14 days/);
  const source=(await db.query("select prosrc from pg_proc where proname='start_fluxknight_basic_free_trial'")).rows[0].prosrc;
  assert.match(source,/pg_advisory_xact_lock/);
 } finally {await db.close();}
});
test('paid subscription and wallet survive an attempted trial activation',async()=>{
 const db=await database();
 try {
  await db.query("insert into organization_subscriptions(organization_id,status,metadata) values($1,'active','{}')",[org]);
  await db.query("insert into flux_credit_wallets(organization_id,balance,status) values($1,9000,'active')",[org]);
  const result=(await db.query("select provision_client_trial_workspace($1,'Synthetic','synthetic','beauty-salons','owner@example.test') as result",[org])).rows[0].result;
  assert.equal(result.trial.reason,'existing_subscription');
  assert.equal((await db.query('select balance from flux_credit_wallets')).rows[0].balance,9000);
  assert.equal((await db.query('select count(*)::int as count from organization_subscriptions')).rows[0].count,1);
  const acl=(await db.query("select has_function_privilege('anon','provision_client_trial_workspace(uuid,text,text,text,text)','execute') as anon,has_function_privilege('service_role','provision_client_trial_workspace(uuid,text,text,text,text)','execute') as service")).rows[0];
  assert.equal(acl.anon,false);assert.equal(acl.service,true);
 } finally {await db.close();}
});

test('first activation grants 250 credits to an existing zero-balance free wallet exactly once',async()=>{
 const db=await database();
 try {
  await db.query(`insert into flux_credit_wallets(organization_id,balance,status,metadata) values($1,0,'paused','{"workspace_mode":"free","trial_available":true}')`,[org]);
  const start=async()=>(await db.query('select start_fluxknight_basic_free_trial($1) as result',[org])).rows[0].result;
  assert.equal((await start()).balance,250);
  await db.query('update flux_credit_wallets set balance=111');
  assert.equal((await start()).balance,111);
  assert.equal((await db.query('select sum(credit_delta)::int as credits,count(*)::int as count from flux_credit_ledger')).rows[0].credits,250);
  assert.equal((await db.query('select count(*)::int as count from flux_credit_ledger')).rows[0].count,1);
 } finally {await db.close();}
});

test('an unexpired legacy trial with no credit grant can recover without resetting a spent trial',async()=>{
 const db=await database();
 try {
  await db.query(`insert into flux_credit_wallets(organization_id,balance,status,metadata) values($1,0,'paused','{"workspace_mode":"free","trial_available":true}')`,[org]);
  await db.query(`insert into organization_subscriptions(organization_id,status,trial_ends_at,current_period_end,metadata) values($1,'trialing',now()+interval '5 days',now()+interval '5 days','{"trial_type":"basic_free_trial"}')`,[org]);
  const start=async()=>(await db.query('select start_fluxknight_basic_free_trial($1) as result',[org])).rows[0].result;
  assert.equal((await start()).balance,250);
  await db.query(`update flux_credit_wallets set balance=0,status='paused',metadata='{"trial_available":true}'`);
  assert.equal((await start()).balance,0);
  assert.equal((await db.query('select count(*)::int as count from flux_credit_ledger')).rows[0].count,1);
 } finally {await db.close();}
});
