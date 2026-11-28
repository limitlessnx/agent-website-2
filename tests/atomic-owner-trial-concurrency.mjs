import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
const url = new URL(process.env.ONBOARDING_TEST_DATABASE_URL || "");
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname === "/onboarding_test", "Disposable localhost onboarding_test only");
const read = path => readFileSync(path, "utf8");
function query(sql, name = "trial-test") {
  return new Promise(resolve => {
    const child = spawn("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-d", url.toString()], { env: { ...process.env, PGAPPNAME: name }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = ""; child.stdout.on("data", data => { out += data; }); child.stderr.on("data", data => { err += data; });
    child.on("error", error => resolve({ code: 1, err: error.message })); child.on("close", code => resolve({ code, out: out.trim(), err })); child.stdin.end(sql);
  });
}
async function ok(sql, name) { const result = await query(sql, name); assert.equal(result.code, 0, result.err); return result.out; }
assert.equal(await ok("select count(*) from pg_tables where schemaname='public'"), "0");
// Roles are cluster-scoped and may already exist in another disposable regression database.
let fixture = read("tests/fixtures/workspace-provisioning-postgres.sql").replace(/CREATE ROLE (anon|authenticated|service_role)[^;]+;/g, "");
await ok(fixture);
for (const path of ["supabase/migrations/20261025211315_20261024141900_client_provisioning_retry_safe.sql", "supabase/migrations/20261024140349_workspace_provisioning_acl.sql", "supabase/migrations/20261125195017_preserve_workspace_state_on_provisioning_retry.sql"]) await ok(read(path));
await ok(`
 alter table audit_logs alter column branch_id drop not null, alter column actor_user_id drop not null;
 alter table flux_credit_wallets add column trial_credit_limit integer,add column trial_ends_at timestamptz,add column current_period_end timestamptz,add column updated_at timestamptz default now();
 create table billing_plans(id uuid primary key default gen_random_uuid(),status text,metadata jsonb,slug text,created_at timestamptz default now());
 create table organization_subscriptions(id uuid primary key default gen_random_uuid(),organization_id uuid,plan_id uuid,status text,current_period_start timestamptz,current_period_end timestamptz,trial_ends_at timestamptz,metadata jsonb,created_at timestamptz default now(),updated_at timestamptz default now());
 create table flux_credit_ledger(organization_id uuid,wallet_organization_id uuid,transaction_type text,action_key text,credit_delta integer,balance_after integer,source text,customer_value_cents integer,reason text);
 insert into billing_plans(status,metadata,slug) values('active','{"plan_code":"basic"}','whatsapp-ai-starter');
`);
await ok(read("supabase/migrations/20260908114525_restrict_flux_credit_rpc_grants.sql").split("create or replace function public.prevent_flux_credit_ledger_mutation")[0]);
await ok(read("supabase/migrations/20260927090355_g1_flux_commercial_control_plane.sql").split("create or replace function public.sync_flux_credit_wallet_from_subscription")[0]);
const original = read("supabase/migrations/20260909170206_free_trial_system_v1.sql");
await ok(original.slice(0, original.indexOf("$function$;") + "$function$;".length));
await ok(read("supabase/migrations/20261128151439_atomic_owner_trial_activation.sql"));
const user = "10000000-0000-4000-8000-000000000001";
const call = `select provision_client_trial_workspace('${user}','Synthetic Wellness','synthetic-wellness','beauty-salons','owner@example.test')->>'organization_id';`;
const holder = query("begin;" + call + "select pg_sleep(3);commit;", "trial-holder");
let locked = false;
for (let index = 0; index < 50; index++) { if (await ok("select count(*) from pg_stat_activity where application_name='trial-holder' and wait_event='PgSleep'") === "1") { locked = true; break; } await delay(100); }
assert.ok(locked);
const [first, retry] = await Promise.all([holder, query(call, "trial-retry")]);
assert.equal(first.code, 0, first.err); assert.equal(retry.code, 0, retry.err); assert.equal(first.out.split("\n")[0], retry.out);
assert.equal(await ok("select count(*) from organizations;select count(*) from organization_memberships;select count(*) from organization_subscriptions;select balance from flux_credit_wallets;select sum(credit_delta) from flux_credit_ledger;"), "1\n1\n1\n250\n250");
await ok("update flux_credit_wallets set balance=83"); await ok(call); assert.equal(await ok("select balance from flux_credit_wallets"), "83");
// A failure in trial activation rolls back workspace, membership and wallet creation.
await ok("update billing_plans set status='inactive'");
const failed = await query(call.replaceAll(user, "10000000-0000-4000-8000-000000000002")); assert.notEqual(failed.code, 0); assert.match(failed.err, /Active Basic billing plan/);
assert.equal(await ok("select count(*) from organizations;select count(*) from organization_memberships;select count(*) from flux_credit_wallets;"), "1\n1\n1");
assert.equal(await ok("select has_function_privilege('anon','provision_client_trial_workspace(uuid,text,text,text,text)','execute');select has_function_privilege('authenticated','provision_client_trial_workspace(uuid,text,text,text,text)','execute');select has_function_privilege('service_role','provision_client_trial_workspace(uuid,text,text,text,text)','execute');"), "f\nf\nt");
console.log("PASS: real PostgreSQL concurrent provisioning + first trial grant, spent credit preservation, atomic rollback and service-only access");
