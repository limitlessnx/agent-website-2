import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const sql = await readFile(new URL("../supabase/migrations/20261210094000_maia_forward_lead_identity_proof.sql", import.meta.url), "utf8");
const uid = (n) => "12345678-1234-4123-8123-" + String(n).padStart(12, "0");
const [org, agent, inbound, conv, customer, other] = [1,2,3,4,5,6].map(uid);
const args = [org,agent,inbound,conv,customer];
const call = "select public.prove_maia_forward_lead_identity($1,$2,$3,$4,$5) as proved";

test("proves only current tenant's Meta ingress linked to the original sender-bound profile", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create table maia_inbound_events (id uuid, organization_id uuid, agent_id uuid, channel text, provider text, external_event_id text, external_conversation_id text, customer_phone text, status text);
      create table crm_conversations (id uuid, organization_id uuid, agent_id uuid, customer_id uuid, channel text, external_thread_id text);
      create table crm_customers (id uuid, organization_id uuid, status text, external_key text, metadata jsonb);
      create table crm_messages (organization_id uuid, conversation_id uuid, external_message_id text, metadata jsonb, direction text, sender_type text, status text);
      create table customer_identity_conflicts (organization_id uuid, status text, customer_ids uuid[]);
      ${sql}
    `);
    await db.query("insert into maia_inbound_events values ($1,$2,$3,'whatsapp','meta_whatsapp','wamid.fixture','2345550101','2345550101','processing')",[inbound,org,agent]);
    await db.query("insert into crm_conversations values ($1,$2,$3,$4,'whatsapp','2345550101')",[conv,org,agent,customer]);
    await db.query("insert into crm_customers values ($1,$2,'active','whatsapp:2345550101', $3)",[customer,org,{created_by:"maia-whatsapp-runtime"}]);
    await db.query("insert into crm_messages values ($1,$2,'whatsapp-inbound:wamid.fixture',$3,'inbound','customer','received')",[org,conv,{maia_event_id:inbound,provider:"meta_whatsapp"}]);
    const proof = async (params=args) => (await db.query(call,params)).rows[0].proved;
    await db.exec("begin read only");
    assert.equal(await proof(),true);
    for (let i=0;i<args.length;i++) assert.equal(await proof(args.map((x,j)=>i===j?other:x)),false);
    await db.exec("rollback");
    for (const stale of [
      "update maia_inbound_events set status='completed'",
      "update maia_inbound_events set provider='twilio'",
      "update maia_inbound_events set external_conversation_id='2345550102'",
      "update maia_inbound_events set external_event_id='manual-fixture'",
      "update crm_conversations set customer_id='" + other + "'",
      "update crm_customers set external_key='legacy-placeholder'",
      "update crm_customers set metadata='{}'",
      "update crm_customers set status='blocked'",
      "update crm_messages set direction='outbound'",
      "update crm_messages set organization_id='" + other + "'",
      "update crm_messages set metadata='{}'",
      "insert into customer_identity_conflicts values ('" + org + "','open',array['" + customer + "'::uuid])",
    ]) {
      await db.exec("begin");
      await db.exec(stale);
      assert.equal(await proof(),false,stale);
      await db.exec("rollback");
    }
    await db.query("insert into customer_identity_conflicts values ($1,'open',array[$2::uuid])",[other,customer]);
    assert.equal(await proof(),true,"unrelated tenant conflicts do not affect this tenant");
    const [acl] = (await db.query(`select 
      pg_catalog.has_function_privilege('authenticated','public.prove_maia_forward_lead_identity(uuid,uuid,uuid,uuid,uuid)','EXECUTE') as authenticated,
      pg_catalog.has_function_privilege('anon','public.prove_maia_forward_lead_identity(uuid,uuid,uuid,uuid,uuid)','EXECUTE') as anon,
      pg_catalog.has_function_privilege('service_role','public.prove_maia_forward_lead_identity(uuid,uuid,uuid,uuid,uuid)','EXECUTE') as service
    `)).rows;
    assert.deepEqual(acl,{authenticated:false,anon:false,service:true});
  } finally {
    await db.close();
  }
});

test("WhatsApp intake saves a customer profile before reasoning and the portal lists profiles without a lead", async () => {
  const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
  const [dedicated, generic, portal] = await Promise.all([
    read("../src/trigger/maia-runtime.ts"),
    read("../src/trigger/tenant-channel-runtime.ts"),
    read("../app/portal/customers/page.tsx"),
  ]);
  const worker = dedicated.slice(dedicated.indexOf("const customerId = payload.customerPhone"));
  assert.match(worker, /resolveCanonicalCustomer\(\{ organizationId: payload\.organizationId, phone: payload\.customerPhone/);
  assert.match(worker, /resolveCanonicalCustomer\([\s\S]*await addCanonicalCrmMessage\([\s\S]*await runMaia\(/);
  assert.match(worker,/await runMaia\([\s\S]*if \(explicitOptIn && customerId\)/);
  assert.match(generic,/await validateRuntimeBinding\(payload\);\s+const customerId = await resolveCustomer\(payload\);/);
  assert.match(generic,/organizationId:payload\.organizationId,[\s\S]*source:"tenant-whatsapp-runtime"/);
  assert.match(portal,/crm_customers\?organization_id=eq\.\$\{encodeURIComponent\(session\.organizationId\)\}/);
  assert.match(portal,/customers\.map\(\(customer\)=>/);
});
