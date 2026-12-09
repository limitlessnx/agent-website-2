-- Rollout step 1: prepare only. No worker or scheduler consumes this outbox.
begin;
create table public.real_estate_inspection_confirmations (
  organization_id uuid not null,
  inspection_id uuid not null,
  appointment_id uuid not null,
  customer_id uuid not null,
  property_id uuid not null,
  status text not null default 'held' check (status in ('held','withdrawn')),
  starts_at timestamptz not null,
  timezone text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, inspection_id),
  foreign key (organization_id,inspection_id) references public.real_estate_inspections(organization_id,id) on delete cascade
);
alter table public.real_estate_inspection_confirmations enable row level security;
revoke all on public.real_estate_inspection_confirmations from public,anon,authenticated;
grant select on public.real_estate_inspection_confirmations to service_role;

create function public.prepare_real_estate_inspection_confirmation()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if new.metadata->>'confirmation_mode' is distinct from 'internal' then return new; end if;
  if new.status not in ('booked','rescheduled') then
    update public.real_estate_inspection_confirmations set status='withdrawn',updated_at=clock_timestamp()
      where organization_id=new.organization_id and inspection_id=new.id and status='held';
    return new;
  end if;
  -- An internal status label alone is not booking evidence.
  perform 1 from public.appointments a
    where a.organization_id=new.organization_id and a.id=new.canonical_appointment_id
    and a.customer_id=new.customer_id and a.correlation_id=new.id
    and a.provider='fluxknight_internal' and a.metadata->>'confirmation_mode'='internal'
    and a.external_event_id is null and a.external_calendar_id is null and a.calendar_resource_id is null
    and a.status=case new.status when 'booked' then 'confirmed' else 'rescheduled' end
    and a.start_at=new.requested_start_at and a.end_at=new.requested_end_at
    and a.start_at>clock_timestamp();
  if not found or new.property_id is null or new.property_verification_status is distinct from 'verified' then
    update public.real_estate_inspection_confirmations set status='withdrawn',updated_at=clock_timestamp()
      where organization_id=new.organization_id and inspection_id=new.id and status='held';
    return new;
  end if;
  if new.status='rescheduled' then
    -- Update only a previously prepared confirmation; never backfill old bookings.
    update public.real_estate_inspection_confirmations
      set starts_at=new.requested_start_at,timezone=new.timezone,updated_at=clock_timestamp()
      where organization_id=new.organization_id and inspection_id=new.id and status='held'
        and appointment_id=new.canonical_appointment_id and customer_id=new.customer_id and property_id=new.property_id;
  elsif old.status in ('requested','requested_verification','unavailable') then
    insert into public.real_estate_inspection_confirmations
      (organization_id,inspection_id,appointment_id,customer_id,property_id,starts_at,timezone)
    values
      (new.organization_id,new.id,new.canonical_appointment_id,new.customer_id,new.property_id,new.requested_start_at,new.timezone)
    on conflict (organization_id,inspection_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.prepare_real_estate_inspection_confirmation() from public,anon,authenticated;
create trigger prepare_real_estate_inspection_confirmation
after update of status,canonical_appointment_id,requested_start_at,requested_end_at,customer_id,property_id,timezone,metadata
on public.real_estate_inspections for each row execute function public.prepare_real_estate_inspection_confirmation();
commit;
