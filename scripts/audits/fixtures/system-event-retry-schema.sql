-- Disposable PostgreSQL only. Minimal schema needed by the exact publisher.
create role anon;
create role authenticated;
create role service_role;
create table public.system_event_contracts(
  event_type text primary key, category text, description text, required_payload_keys text[],
  status text default 'active', updated_at timestamptz default now(), contract_version int default 1
);
create table public.organization_systems(id uuid primary key, organization_id uuid not null, system_id uuid not null, status text);
create table public.crm_customers(id uuid, organization_id uuid);
create table public.crm_conversations(id uuid, organization_id uuid);
create table public.domain_events(
  id uuid primary key default gen_random_uuid(), organization_id uuid not null,
  source_system_id uuid, target_system_id uuid, customer_id uuid, conversation_id uuid,
  correlation_id uuid, causation_id uuid, event_type text, source text,
  payload jsonb, status text, idempotency_key text, metadata jsonb, unique(organization_id,id)
);
create function public.organization_can_use_system(uuid,uuid) returns bool language sql as 'select true';
insert into public.system_event_contracts(event_type,required_payload_keys)
values ('lead.created', '{}'), ('appointment.booked', array['appointmentId','startAt','endAt']);
insert into public.organization_systems values
('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','active'),
('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000004','active');
