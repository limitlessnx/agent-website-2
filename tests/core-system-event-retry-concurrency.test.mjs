import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import test, { before } from "node:test";
import { checkGoogleInspectionConnectionGeneration } from "../lib/leo-execution/inspection-routing-proof.mjs";

const run = promisify(execFile);
const db = process.env.CORE_SYSTEM_EVENT_TEST_DATABASE_URL;
if (db) {
  const url = new URL(db);
  // Never accept an arbitrary or remote database.
  if (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" ||
      url.pathname !== "/core_event_retry_test" || url.search || url.hash) {
    throw new Error("Use the dedicated disposable localhost event retry database.");
  }
}
const read = (p) => readFileSync(new URL("../"+p, import.meta.url), "utf8");
const fixture = (name) => read("scripts/audits/fixtures/system-event-retry-"+name+".sql");
const baseline = read("supabase/migrations/20260926221916_b4_enforce_system_event_contracts.sql");
const index = read("supabase/migrations/20260926201344_b1_system_event_orchestration_foundation.sql")
  .match(/create unique index if not exists domain_events_org_idempotency_uidx[\s\S]*?;/)?.[0];
assert.ok(index, "Use the exact existing partial index from the repository");

const sql = async (q, app = "core-event-fixture-observer") => (await run("psql",
  [db, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", q],
  { env: { ...process.env, PGAPPNAME: app }, timeout: 20000, maxBuffer: 1024*1024 })).stdout.trim();
const A = "00000000-0000-4000-8000-000000000001";
const B = "00000000-0000-4000-8000-000000000002";
const SA = "00000000-0000-4000-8000-000000000003";
const SB = "00000000-0000-4000-8000-000000000004";
const literal = (s) => s === null ? "null" : "'" + s.replaceAll("'", "''") + "'";
const call = (org,source,key,type="lead.created",payload="{}",sourceLabel="system") =>
  "select public.publish_system_event(" + [org,source,type,payload].map(literal).join(",") +
  ",p_idempotency_key=>" + literal(key) + ",p_source=>" + literal(sourceLabel) + ");";
const uuid = (s) => s.split("\n").find((l) => /^[0-9a-f-]{36}$/.test(l));

async function awaitActivity(app, waitEvent) {
  for (let i=0;i<45;i++) {
    const probe = await sql("select exists(select from pg_stat_activity where application_name="
      + literal(app)+" and wait_event="+literal(waitEvent)+");");
    if (probe === "t") return;
    await delay(70);
  }
  throw Error("Fixture did not observe overlapping sessions: " + app);
}

async function overlap(key, suffix, contenderType="lead.created") {
  const holderApp = "core-event-holder-"+suffix;
  const contenderApp = "core-event-contender-"+suffix;
  const holder = sql("begin;"+call(A,SA,key)+"select pg_sleep(5);commit;", holderApp)
    .then(value => ({value}), error => ({error}));
  await awaitActivity(holderApp,"PgSleep");
  const contender = sql(call(A,SA,key,contenderType),contenderApp).then(value => ({value}),error => ({error}));
  try {
    await awaitActivity(contenderApp,"transactionid");
    return await Promise.all([holder,contender]);
  } finally {
    await Promise.allSettled([holder,contender]);
  }
}

if (db) before(async () => {
  assert.equal(await sql("select current_database();"), "core_event_retry_test");
  assert.equal(await sql("select to_regclass('public.domain_events') is null;"), "t");
  await sql(fixture("schema")+index+baseline);
});

test("independent disposable transactions verify baseline and candidate event retries", {skip:!db}, async () => {
  const first = await sql(call(A,SA,"before"));
  assert.equal(await sql(call(A,SA,"before")),first);
  await assert.rejects(sql(call(A,SA," before ")),/duplicate key/i);

  const [baseWinner,baseRetry] = await overlap("baseline-overlap","baseline");
  assert.ok(uuid(baseWinner.value||""));
  assert.match(baseRetry.error?.stderr||"",/duplicate key/i);
  assert.equal(await sql("select count(*) from public.domain_events where idempotency_key='baseline-overlap';"),"1");

  await sql("insert into public.system_event_contracts(event_type,required_payload_keys) values ('lead.qualified','{}');");
  await sql(fixture("candidate"));
  assert.equal(await sql(call(A,SA," before ")),first);
  assert.equal(await sql(call(A,SA,"before","lead.qualified")),first, "C2 fixture alone cannot distinguish two valid operations");
  const [winner,retry] = await overlap("candidate-overlap","candidate");
  assert.ok(uuid(winner.value||""));
  assert.equal(uuid(retry.value||""),uuid(winner.value));
  assert.notEqual(await sql(call(B,SB,"candidate-overlap")),uuid(winner.value));
  assert.equal(await sql("select count(*) from public.domain_events where idempotency_key='candidate-overlap';"),"2");
  await assert.rejects(sql(call(A,SB,"before")),/Source system is not active in organization/);
  await assert.rejects(sql(call(A,SA,"before","appointment.booked")),/missing required payload key/);
  assert.notEqual(await sql(call(A,SA,"   ")),await sql(call(A,SA,null)));
  assert.equal(await sql("select has_function_privilege('anon','public.publish_system_event(uuid,uuid,text,jsonb,uuid,uuid,uuid,uuid,uuid,text,text)','EXECUTE');"),"f");
  await sql(fixture("identity"));
  assert.equal(await sql(call(A,SA," before ")),first);
  await assert.rejects(sql(call(A,SA,"before","lead.qualified")),/does not match original operation/);
  await assert.rejects(sql(call(A,SA,"before","lead.created",'{"leadId":"changed"}')),/does not match original operation/);
  await assert.rejects(sql(call(A,SA,"before","lead.created","{}","other-agent")),/does not match original operation/);
  await assert.rejects(sql(call(A,SB,"before")),/Source system is not active in organization/);
  const [sameWinner,sameRetry] = await overlap("identity-exact","identity-exact");
  assert.ok(uuid(sameWinner.value||""));
  assert.equal(uuid(sameRetry.value||""),uuid(sameWinner.value));
  const [differentWinner,differentRetry] = await overlap("identity-distinct","identity-distinct","lead.qualified");
  assert.ok(uuid(differentWinner.value||""));
  assert.match(differentRetry.error?.stderr||"",/does not match original operation/);
  assert.equal(await sql("select event_type from public.domain_events where idempotency_key='identity-distinct';"),"lead.created");
  assert.notEqual(await sql(call(B,SB,"identity-distinct","lead.qualified")),uuid(differentWinner.value));

});

test("disposable inspection approval commits a request and its event together", {skip:!db}, async () => {
  const R = "00000000-0000-4000-8000-000000000009";
  const CA = "00000000-0000-4000-8000-00000000000a";
  const CB = "00000000-0000-4000-8000-00000000000b";
  const key = "real-estate-inspection:"+R+":appointment-request";
  const callApproval = (org=A, source=SA, end="2026-12-11T10:00:00Z") =>
    "select inspection_fixture.approve(" + [org,R,source,"2026-12-11T09:00:00Z",end,SA].map(literal).join(",")+");";
  const state = who => "select status || ':' || coalesce(event_id::text,'none') from inspection_fixture.requests where organization_id="+literal(who)+";";
  const events = who => "select count(*) from public.domain_events where organization_id="+literal(who)+" and idempotency_key="+literal(key)+";";
  await sql(fixture("identity")+read("scripts/audits/fixtures/inspection-booking-atomicity.sql") +
    "insert into public.crm_customers values ("+[CA,A].map(literal)+"),("+[CB,B].map(literal)+");" +
    "insert into inspection_fixture.requests(organization_id,id,customer_id) values ("+[A,R,CA].map(literal)+"),("+[B,R,CB].map(literal)+");");

  // Failing the state/link write after publication must roll back the event too.
  await sql("alter table inspection_fixture.requests add constraint force_link_failure check (event_id is null);");
  await assert.rejects(sql(callApproval()), /force_link_failure/);
  assert.equal(await sql(state(A)), "requested:none");
  assert.equal(await sql(events(A)), "0");
  await sql("alter table inspection_fixture.requests drop constraint force_link_failure;");
  await assert.rejects(sql(callApproval(A,SB)), /Source system is not active in organization/);
  assert.equal(await sql(state(A)), "requested:none");
  assert.equal(await sql(events(A)), "0");

  const holder = sql("begin;"+callApproval()+"select pg_sleep(5);commit;", "inspection-fixture-holder");
  try {
    await awaitActivity("inspection-fixture-holder","PgSleep");
    assert.equal(await sql(state(A)), "requested:none", "neither change is visible before commit");
    assert.equal(await sql(events(A)), "0");
    const contender = sql(callApproval(), "inspection-fixture-contender");
    try {
      await awaitActivity("inspection-fixture-contender","transactionid");
      const [first,retry] = await Promise.all([holder,contender]);
      const eventId = uuid(first);
      assert.ok(eventId);
      assert.equal(uuid(retry),eventId);
      assert.equal(await sql(state(A)),"booking_pending:"+eventId);
      assert.equal(await sql(events(A)),"1");
      await assert.rejects(sql(callApproval(A,SA,"2026-12-11T10:30:00Z")),/does not match approved operation/);
      assert.equal(await sql(events(B)),"0");
      assert.notEqual(await sql(callApproval(B,SB)),eventId);
      assert.equal(await sql(events(B)),"1");
    } finally { await Promise.allSettled([contender]); }
  } finally { await Promise.allSettled([holder]); }
});

test("exact inspection transition, canonical link and audit roll back together", {skip:!db}, async () => {
  const raw = read("supabase/migrations/20261025210604_20261024141300_real_estate_inspections.sql");
  const audited = read("supabase/migrations/20261025211249_20261024141800_real_estate_atomic_audit.sql");
  const extract = (source, name) => {
    const match = source.match(new RegExp("create or replace function public\\."+name+"\\([\\s\\S]*?\\$\\$;"));
    assert.ok(match, name+" must use the exact repository SQL");
    return match[0];
  };
  const inspectionDDL = raw.match(/create table public\.real_estate_inspections \([\s\S]*?\n\);/)?.[0];
  assert.ok(inspectionDDL);
  const R = "00000000-0000-4000-8000-000000000010";
  const CA = "00000000-0000-4000-8000-000000000011";
  const PA = "00000000-0000-4000-8000-000000000012";
  const PB = "00000000-0000-4000-8000-000000000013";
  const setup = fixture("identity") + read("scripts/audits/fixtures/inspection-audited-prerequisites.sql")
    + inspectionDDL
    + extract(raw,"transition_real_estate_inspection")
    + extract(audited,"assert_real_estate_mutation_scope")
    + extract(audited,"transition_real_estate_inspection_with_audit")
    + read("scripts/audits/fixtures/inspection-audited-atomicity.sql");
  await sql(setup
    + "insert into public.organizations values ("+literal(A)+",'example-a','active','{\"industry\":\"real estate\"}'),("
    + literal(B)+",'example-b','active','{\"industry\":\"hospitality\"}');"
    + "insert into public.properties values ("+[A,PA,"active"].map(literal)+"),("+[B,PB,"active"].map(literal)+");"
    + "insert into public.crm_customers values ("+[CA,A].map(literal)+");"
    + "insert into public.real_estate_inspections(id,organization_id,customer_id) values ("+[R,A,CA].map(literal)+");");
  const fixtureBinding = {
    version:1, organizationId:A, sourceSystemId:SA, resourceId:SA,
    provider:"google_calendar", integrationId:"test-integration", calendarId:"fixture-calendar",
    resourceTimeZone:"Africa/Lagos", membershipId:null,
    connectionSelectedAt:"2026-12-10T10:00:00.123456Z",
    providerSubject:"synthetic-subject-a", credentialGeneration:"synthetic-generation-a",
  };
  const call = (org=A,source=SA,property=PA,actor="fixture-owner",binding=fixtureBinding) =>
    "select inspection_fixture.approve_audited("+[org,R,source,property,"2026-12-11T09:00:00Z",
      "2026-12-11T10:00:00Z",SA,actor,JSON.stringify(binding)].map(literal).join(",")+");";
  const counts = () => sql("select (select count(*) from public.domain_events where correlation_id="+literal(R)
    +") || ':' || (select count(*) from public.audit_logs) || ':' || (select status from public.real_estate_inspections);");
  await assert.rejects(sql(call(B,SB,PB)),/active real-estate organization/);
  await assert.rejects(sql(call(A,SA,PA,"")),/Authenticated audit actor/);
  await assert.rejects(sql(call(A,SA,PB)),/active verified property in organization/);
  assert.equal(await counts(),"0:0:requested");
  await sql("alter table public.audit_logs add constraint force_audit_failure check (false);");
  await assert.rejects(sql(call()),/force_audit_failure/);
  assert.equal(await counts(),"0:0:requested");
  await sql("alter table public.audit_logs drop constraint force_audit_failure;");
  const eventId = await sql(call());
  assert.ok(uuid(eventId));
  assert.equal(await sql(call()),eventId);
  assert.equal(await counts(),"1:1:booking_pending");
  await assert.rejects(sql(call(A,SA,PA,"fixture-owner",{...fixtureBinding,credentialGeneration:"reconnected"})),
    /does not match approved operation/);

  // Composition only: consume the commit's exact event using independent rows
  // and synthetic credential evidence. No credential retrieval, send or booking.
  const approved = JSON.parse(await sql("select (payload->'approvedBinding')::text from public.domain_events where organization_id="+literal(A)+" and id="+literal(eventId)+";"));
  assert.deepEqual(approved,fixtureBinding);
  const integration={organization_id:A,id:"test-integration",provider:"google_calendar",
    status:"connected",configuration:{calendar_selection_pending:false},
    last_connected_at:"2026-12-10T10:00:00.123456Z"};
  const probe=(credential,current=integration)=>{
    const routing=checkGoogleInspectionConnectionGeneration({
      organizationId:A,approved,integration:current,
      sourceSystem:{organization_id:A,id:SA,status:"active"},
      resource:{organization_id:A,id:SA,status:"active",provider:"google_calendar",
        integration_id:"test-integration",external_calendar_id:"fixture-calendar",
        timezone:"Africa/Lagos",assigned_membership_id:null},
    });
    if (!routing.matches) return routing.reason;
    return credential?.organizationId===A && credential.integrationId===approved.integrationId
      && credential.providerSubject===approved.providerSubject
      && credential.generation===approved.credentialGeneration ? "eligible_for_availability_check" : "hold";
  };
  const evidence={organizationId:A,integrationId:"test-integration",
    providerSubject:"synthetic-subject-a",generation:"synthetic-generation-a"};
  assert.equal(probe(evidence),"eligible_for_availability_check");
  assert.equal(probe(undefined),"hold");
  assert.equal(probe({...evidence,organizationId:B}),"hold");
  assert.equal(probe({...evidence,integrationId:"another-integration"}),"hold");
  assert.equal(probe({...evidence,providerSubject:"synthetic-subject-b"}),"hold");
  assert.equal(probe({...evidence,generation:"reconnected"}),"hold");
  assert.equal(probe(evidence,{...integration,last_connected_at:"2026-12-10T10:00:00.123457Z"}),"connection_generation_unverified");
  assert.equal(await counts(),"1:1:booking_pending");
  assert.equal(await sql("select booking_request_event_id from public.real_estate_inspections;"),eventId);
  assert.equal(await sql("select metadata->>'actor_id' from public.audit_logs;"),"fixture-owner");
  assert.equal(await sql("select canonical_appointment_id is null from public.real_estate_inspections;"),"t");
});

test("fenced refresh cannot overwrite an approved connection replaced during refresh", {skip:!db}, async () => {
  const binding=read("supabase/migrations/20260726115230_secure_integration_credentials.sql");
  const bindingSetup=binding.slice(0,binding.indexOf("create or replace function public.disconnect_organization_integration"));
  assert.ok(bindingSetup.includes("create or replace function public.upsert_integration_credentials"));
  const refresh=read("supabase/migrations/20260927113512_f2_persist_google_calendar_token_refresh.sql");
  const ia="00000000-0000-4000-8000-000000000015", ib="00000000-0000-4000-8000-000000000016";
  const old="00000000-0000-4000-8000-000000000017", current="00000000-0000-4000-8000-000000000018";
  const put=(id,generation,subject,token)=>`select public.upsert_integration_credentials(${literal(id)},${literal(JSON.stringify({
    connection_generation:generation,verified_provider_subject:subject,access_token:token,
  }))},'{"calendar_selection_pending":false}');update public.organization_integrations set status='connected' where id=${literal(id)};`;
  const get=(org,id,generation,subject)=>"select coalesce(calendar_fence_fixture.bound_credentials("
    +[org,id,generation,subject].map(literal).join(",")+",false)->>'access_token','held');";
  const renew=(org,id,generation,subject,token)=>"select calendar_fence_fixture.refresh_bound("
    +[org,id,generation,subject,token,"2026-12-11T10:00:00Z"].map(literal).join(",")+");";
  await sql(read("scripts/audits/fixtures/google-calendar-credential-prerequisites.sql")+bindingSetup+refresh
    +read("scripts/audits/fixtures/google-calendar-credential-fence.sql")
    +"insert into public.organization_integrations(id,organization_id,provider,status) values ("
    +[ia,A,"google_calendar","configured"].map(literal)+"),("+[ib,B,"google_calendar","configured"].map(literal)+");");
  assert.equal(await sql("select has_function_privilege('authenticated','calendar_fence_fixture.refresh_bound(uuid,uuid,uuid,text,text,timestamptz)','execute');"),"f");
  await sql(put(ia,old,null,"legacy"));
  assert.equal(await sql(get(A,ia,old,"subject-a")),"held");
  await sql(put(ia,old,"subject-a","old")+put(ib,old,"subject-a","tenant-b"));
  assert.equal(await sql(get(A,ia,old,"subject-a")),"old");
  assert.equal(await sql(get(A,ib,old,"subject-a")),"held");
  assert.equal(await sql(renew(A,ia,old,"wrong","must-not-write")),"f");
  assert.equal(await sql(renew(A,ia,old,"subject-a","refreshed")),"t");
  assert.equal(await sql(get(A,ia,old,"subject-a")),"refreshed");
  const sealedId="select secret_id from public.integration_secret_bindings where integration_id="+literal(ia)+";";
  const previousVaultId=await sql(sealedId);
  const reconnect=sql("begin;"+put(ia,current,"subject-b","replacement")+"select pg_sleep(5);commit;","calendar-reconnect-holder");
  try {
    await awaitActivity("calendar-reconnect-holder","PgSleep");
    const stale=sql(renew(A,ia,old,"subject-a","stale-must-not-write"),"calendar-old-refresh");
    try {
      await awaitActivity("calendar-old-refresh","transactionid");
      await reconnect;
      assert.equal(await stale,"f");
    } finally { await Promise.allSettled([stale]); }
  } finally { await Promise.allSettled([reconnect]); }
  assert.equal(await sql(sealedId),previousVaultId,"the existing upsert reuses the Vault ID");
  assert.equal(await sql(get(A,ia,old,"subject-a")),"held");
  assert.equal(await sql(get(A,ia,current,"subject-a")),"held");
  assert.equal(await sql(get(A,ia,current,"subject-b")),"replacement");
  assert.equal(await sql(get(B,ib,old,"subject-a")),"tenant-b");
});
