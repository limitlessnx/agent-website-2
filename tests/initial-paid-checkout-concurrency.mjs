import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
const url = new URL(process.env.PAID_CHECKOUT_TEST_DATABASE_URL || "");
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname === "/paid_checkout_test", "Disposable localhost paid_checkout_test only");
const read = path => readFileSync(path,"utf8");
function query(sql,name="paid-checkout-test") { return new Promise(resolve=>{
 const child=spawn("psql",["-X","-q","-A","-t","-v","ON_ERROR_STOP=1","-d",url.toString()],{env:{...process.env,PGAPPNAME:name},stdio:["pipe","pipe","pipe"]});let out="",err="";child.stdout.on("data",d=>{out+=d;});child.stderr.on("data",d=>{err+=d;});child.on("error",e=>resolve({code:1,err:e.message}));child.on("close",code=>resolve({code,out:out.trim(),err}));child.stdin.end(sql);
 }); }
async function ok(sql,name){const result=await query(sql,name);assert.equal(result.code,0,result.err);return result.out;}
assert.equal(await ok("select count(*) from pg_tables where schemaname='public'"),"0");
await ok(read("tests/fixtures/initial-checkout.sql").replace(/create role (anon|authenticated|service_role)[^;]*;/gi,""));
await ok(read("supabase/migrations/20260908114525_restrict_flux_credit_rpc_grants.sql").split("create or replace function public.prevent_flux_credit_ledger_mutation")[0]);
await ok(read("supabase/migrations/20260927090355_g1_flux_commercial_control_plane.sql").split("create or replace function public.sync_flux_credit_threshold_notification")[0]);
await ok(read("supabase/migrations/20260927091057_g1_flux_subscription_plan_code_fix.sql"));
await ok(read("supabase/migrations/20261128203626_initial_paid_checkout_activation.sql"));
const proof={status:"successful",tx_ref:"synthetic-tx",currency:"NGN",amount:50000,customer_email:"owner@example.test",provider_subscription_id:"provider-123",provider_transaction_id:"txn-123",plan_id:"20000000-0000-4000-8000-000000000001",plan_code:"basic",monthly_credits:2500,payment_plan_id:"174805"};
const call="select activate_initial_flutterwave_checkout('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','"+JSON.stringify(proof)+"')->>'subscriptionId';";
const holder=query("begin;"+call+"select pg_sleep(3);commit;","paid-holder");let locked=false;
for(let i=0;i<50;i++){if(await ok("select count(*) from pg_stat_activity where application_name='paid-holder' and wait_event='PgSleep'")==="1"){locked=true;break;}await delay(100);}assert.ok(locked);
const [first,retry]=await Promise.all([holder,query(call,"paid-retry")]);assert.equal(first.code,0,first.err);assert.equal(retry.code,0,retry.err);assert.equal(first.out.split("\n")[0],retry.out);
assert.equal(await ok("select count(*) from organization_subscriptions;select balance from flux_credit_wallets;select sum(credit_delta) from flux_credit_ledger;select count(*) from audit_logs;"),"1\n2500\n2500\n1");
await ok("update flux_credit_wallets set balance=2137");await ok(call);assert.equal(await ok("select balance from flux_credit_wallets"),"2137");
console.log("PASS: independent paid callbacks activate one subscription, one monthly credit grant and one audit; replay preserves spent credits");
