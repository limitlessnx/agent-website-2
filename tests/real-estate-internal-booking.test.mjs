import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const id=(n)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const [org,other,property,foreign,customer,system,catalog,pending,r1,r2,r3,external]=Array.from({length:12},(_,i)=>id(i+1));
const start="2099-01-02T10:00:00Z",end="2099-01-02T11:00:00Z";
const migration=(name)=>readFileSync("supabase/migrations/"+name,"utf8");

test("in-app inspection lifecycle is atomic, tenant-scoped, capacity-safe, auditable and silent",async(t)=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table organizations(id uuid primary key,slug text,status text,metadata jsonb);
    create table properties(id uuid primary key,organization_id uuid,status text);
    create table crm_customers(id uuid primary key,organization_id uuid,status text);
    create table system_catalog(id uuid primary key,slug text);
    create table organization_systems(id uuid primary key,organization_id uuid,system_id uuid,status text);
    create table appointment_availability_settings(organization_id uuid primary key,availability_configuration jsonb);
    create table appointments(id uuid primary key default gen_random_uuid(),organization_id uuid,customer_id uuid,
      appointment_system_id uuid not null,correlation_id uuid,status text,title text,start_at timestamptz,end_at timestamptz,
      timezone text,provider text,external_event_id text,external_calendar_id text,calendar_resource_id uuid,
      metadata jsonb,updated_at timestamptz);
    create table real_estate_inspections(id uuid primary key,organization_id uuid,customer_id uuid,status text,
      canonical_appointment_id uuid,booking_request_event_id uuid,appointment_external_event_id text,property_id uuid,
      property_verification_status text,requested_start_at timestamptz,requested_end_at timestamptz,approved_by text,
      approved_at timestamptz,unavailable_reason text,metadata jsonb default '{}'::jsonb, updated_at timestamptz,timezone text default 'Africa/Lagos');
    create table audit_logs(organization_id uuid,action text,resource_type text,resource_id text,metadata jsonb);
  `);
  const audit=migration("20261025211249_20261024141800_real_estate_atomic_audit.sql");
  await db.exec(audit.slice(audit.indexOf("create or replace function public.assert_real_estate_mutation_scope"),audit.indexOf("create or replace function public.save_real_estate_estate_with_audit")));
  await db.exec(migration("20261025210454_20261024141000_appointment_capacity_guard.sql"));
  await db.exec(migration("20261209130500_real_estate_internal_inspection_booking.sql"));
  await db.exec(`
    insert into organizations values ('${org}','realty-one','active','{"industry":"real estate"}'),('${other}','realty-two','active','{"industry":"real estate"}');
    insert into properties values ('${property}','${org}','active'),('${foreign}','${other}','active');
    insert into crm_customers values ('${customer}','${org}','active');
    insert into system_catalog values ('${catalog}','real-estate');
    insert into organization_systems values ('${system}','${org}','${catalog}','active');
    insert into appointment_availability_settings values ('${org}','{"maxConcurrentAppointments":2}');
    insert into real_estate_inspections(id,organization_id,customer_id,status) values
      ('${pending}','${org}','${customer}','requested'),('${r1}','${org}','${customer}','requested'),
      ('${r2}','${org}','${customer}','requested_verification'),('${r3}','${org}','${customer}','requested'),
      ('${external}','${org}','${customer}','unavailable');
    update real_estate_inspections set booking_request_event_id=gen_random_uuid() where id='${external}';
  `);
  const act=async(inspection,action="confirm", options={})=>{
    const {rows}=await db.query("select * from record_real_estate_internal_booking($1,$2,$3,$4,$5,$6,$7)",
      [options.org||org,inspection,"authorized-agent",action,options.property||property,options.start||start,options.end||end]);
    return rows[0];
  };
  await assert.rejects(act(r1,"confirm",{org:other}),/not found in this organization/);
  await assert.rejects(act(r1,"confirm",{property:foreign}),/active property in this workspace/);
  await assert.rejects(act(r1,"confirm",{start:"2000-01-01T10:00:00Z"}),/future start/);
  await assert.rejects(act(external),/existing calendar booking attempt/);
  const privileges=(await db.query(`select has_function_privilege('authenticated','record_real_estate_internal_booking(uuid,uuid,text,text,uuid,timestamptz,timestamptz)','execute') as user_can_run,
    has_function_privilege('service_role','record_real_estate_internal_booking(uuid,uuid,text,text,uuid,timestamptz,timestamptz)','execute') as service_can_run`)).rows[0];
  assert.deepEqual(privileges,{user_can_run:false,service_can_run:true});

  const first=await act(r1);
  assert.equal(first.status,"booked");
  assert.equal(first.appointment_external_event_id,null);
  assert.equal(first.approved_by,"authorized-agent");
  assert.equal((await act(r1)).canonical_appointment_id,first.canonical_appointment_id);
  assert.equal((await act(r2)).status,"booked");
  await assert.rejects(act(r3),/TENANT_APPOINTMENT_CAPACITY_REACHED/);
  const before=(await db.query("select status,canonical_appointment_id from real_estate_inspections where id=$1",[r3])).rows[0];
  assert.deepEqual(before,{status:"requested",canonical_appointment_id:null});
  const next=await act(r1,"reschedule",{start:"2099-01-02T11:00:00Z",end:"2099-01-02T12:00:00Z"});
  assert.equal(next.status,"rescheduled");
  assert.equal(next.canonical_appointment_id,first.canonical_appointment_id);
  assert.equal((await act(r3)).status,"booked");
  assert.equal((await act(r2,"cancel")).status,"cancelled");
  assert.equal((await act(r2,"cancel")).status,"cancelled");
  const {rows}=await db.query("select status,provider,external_event_id from appointments order by status");
  assert.deepEqual(rows.map(x=>x.status),["cancelled","confirmed","rescheduled"]);
  assert.ok(rows.every(x=>x.provider==="fluxknight_internal" && x.external_event_id===null));
  const logs=(await db.query("select metadata from audit_logs")).rows;
  assert.equal(logs.length,5);
  assert.ok(logs.every(x=>x.metadata.client_notification==="not_sent"));
  const untouched=(await db.query("select status from real_estate_inspections where id=$1",[pending])).rows[0];
  assert.equal(untouched.status,"requested");
});
