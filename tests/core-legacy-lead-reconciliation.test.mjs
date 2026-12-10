import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const base = await readFile(new URL("../supabase/migrations/20260927000230_c1_c5_unified_customer_conversation_timeline.sql", import.meta.url), "utf8");
const normalize = base.slice(base.indexOf("create or replace function public.normalize_customer_identifier"), base.indexOf("create or replace function public.resolve_crm_customer"));
const audit = await readFile(new URL("../scripts/audits/legacy-lead-reconciliation.sql", import.meta.url), "utf8");
const org = "00000000-0000-0000-0000-000000000001";
const other = "00000000-0000-0000-0000-000000000002";
const uid = (n) => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");

test("reports only tenant-scoped counts without linking, mutating or exposing customer records", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`
      create table leads (id uuid primary key, organization_id uuid, phone text, email text);
      create table crm_customers (id uuid primary key, organization_id uuid, status text, phone text, email text);
      create table customer_identifiers (organization_id uuid, customer_id uuid, identifier_type text, normalized_value text, verified boolean);
      ${normalize}
    `);
    for (const [n, phone, email] of [[10,"+111",null],[11,null,null],[12,"+222",null],[13,null," abc@example.com "],[14,"+333","mix@example.com"],[15,"+444",null],[16,"+444",null],[17,null,null],[18,"+555",null],[19,"+666",null],[20,null,null]]) {
      await db.query("insert into leads values ($1,$2,$3,$4)", [uid(n),org,phone,email]);
    }
    await db.query("insert into leads values ($1,$2,$3,null)", [uid(60),other,"+111"]);
    for (const [n, tenant, status, phone, email] of [[30,org,"active","+111",null],[31,org,"active",null,null],[32,org,"active","+222",null],[33,org,"active",null,"ABC@EXAMPLE.COM"],[34,org,"active","+333",null],[35,org,"active",null,"mix@example.com"],[36,org,"active","+444",null],[37,org,"archived",null,null],[38,other,"active","+555",null],[39,org,"active",null,null],[40,org,"active",null,null]]) {
      await db.query("insert into crm_customers values ($1,$2,$3,$4,$5)", [uid(n),tenant,status,phone,email]);
    }
    for (const [tenant, customer, type, value, verified] of [[org,30,"external","legacy-lead:"+uid(10),true],[org,31,"external","legacy-lead:"+uid(11),false],[org,37,"external","legacy-lead:"+uid(17),true],[other,38,"external","legacy-lead:"+uid(18),true],[org,39,"whatsapp","+666",true],[org,40,"external","legacy-lead:"+uid(19),true],[other,30,"external","legacy-lead:"+uid(60),true]]) {
      await db.query("insert into customer_identifiers values ($1,$2,$3,$4,$5)", [tenant,uid(customer),type,value,verified]);
    }
    const run = async (tenant) => (await db.query(audit, [tenant])).rows[0];
    await db.exec("begin read only");
    assert.deepEqual(await run(org), {total:11, existing_verified_alias:1, unverified_alias_review:1, contact_only_review:2, conflict_review:4, excluded_customer:1, no_candidate:2});
    assert.deepEqual(await run(other), {total:1, existing_verified_alias:0, unverified_alias_review:0, contact_only_review:0, conflict_review:0, excluded_customer:0, no_candidate:1});
    assert.equal((await run(uid(99))).total, 0);
    assert.deepEqual(await run(org), await run(org));
    await db.exec("rollback");
  } finally {
    await db.close();
  }
});
