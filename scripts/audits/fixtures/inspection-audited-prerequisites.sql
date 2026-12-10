-- Synthetic dependencies for the unmodified inspection table and audited SQL functions.
create table public.organizations(id uuid primary key, slug text, status text not null, metadata jsonb);
create table public.leads(organization_id uuid not null,id uuid not null,unique(organization_id,id));
create table public.crm_leads(organization_id uuid not null,id uuid not null,unique(organization_id,id));
alter table public.crm_customers add unique(organization_id,id);
create table public.properties(organization_id uuid not null,id uuid not null,status text,unique(organization_id,id));
create table public.appointments(organization_id uuid not null,id uuid not null,customer_id uuid,
  status text,external_event_id text,start_at timestamptz,end_at timestamptz,unique(organization_id,id));
create table public.audit_logs(organization_id uuid,action text,resource_type text,resource_id text,metadata jsonb);
create schema if not exists inspection_fixture;
insert into public.system_event_contracts(event_type,required_payload_keys)
values ('appointment.requested',array['requestedStart']) on conflict(event_type) do nothing;
