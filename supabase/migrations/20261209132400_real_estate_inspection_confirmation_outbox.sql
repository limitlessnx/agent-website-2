-- Default-held outbox. Only an explicitly authorized single-record pilot may claim it.
begin;
create table public.real_estate_inspection_confirmations (
  organization_id uuid not null,
  inspection_id uuid not null,
  appointment_id uuid not null,
  customer_id uuid not null,
  property_id uuid not null,
  status text not null default 'held' check (status in ('held','withdrawn','submitting','accepted','failed','unknown')),
  provider_message_id text,
  provider_error_code text,
  starts_at timestamptz not null,
  timezone text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, inspection_id),
  foreign key (organization_id,inspection_id) references public.real_estate_inspections(organization_id,id) on delete cascade
);
alter table public.real_estate_inspection_confirmations enable row level security;
revoke all on public.real_estate_inspection_confirmations from public,anon,authenticated;
grant select, update (status, provider_message_id, provider_error_code, updated_at) on public.real_estate_inspection_confirmations to service_role;

create function public.prepare_real_estate_inspection_confirmation()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if new.metadata->>'confirmation_mode' is distinct from 'internal' then return new; end if;
  -- Respect the bounded provider submission window. After a stalled worker
  -- ages out, agents can change the booking, but the attempt is not replayed.
  if (old.status, old.requested_start_at, old.requested_end_at, old.timezone) is distinct from
    (new.status, new.requested_start_at, new.requested_end_at, new.timezone)
    and exists (select 1 from public.real_estate_inspection_confirmations q where
      q.organization_id=new.organization_id and q.inspection_id=new.id and q.status='submitting'
      and q.updated_at>clock_timestamp()-interval '20 seconds') then
    raise exception 'WhatsApp confirmation is being submitted. Wait a moment before changing this booking.';
  end if;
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
-- Claim once against the still-current canonical booking. No claim expiry or
-- automatic requeue: a process crash after submission is not safe to retry.
create function public.claim_real_estate_inspection_confirmation(
  p_org uuid,p_inspection uuid,p_customer uuid,p_starts_at timestamptz,p_timezone text,p_phone text
) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_inspection public.real_estate_inspections%rowtype;
begin
  select * into v_inspection from public.real_estate_inspections
    where organization_id=p_org and id=p_inspection for update;
  if not found or v_inspection.status not in ('booked','rescheduled')
    or v_inspection.metadata->>'confirmation_mode' is distinct from 'internal'
    or v_inspection.property_verification_status is distinct from 'verified'
    or v_inspection.customer_id is distinct from p_customer
    or v_inspection.requested_start_at is distinct from p_starts_at
    or v_inspection.timezone is distinct from p_timezone
    or p_starts_at<=clock_timestamp() then return false; end if;
  perform 1 from public.appointments a where a.organization_id=p_org and a.id=v_inspection.canonical_appointment_id
    and a.correlation_id=p_inspection and a.customer_id=p_customer and a.provider='fluxknight_internal'
    and a.metadata->>'confirmation_mode'='internal' and a.external_event_id is null
    and a.external_calendar_id is null and a.calendar_resource_id is null
    and a.status=case v_inspection.status when 'booked' then 'confirmed' else 'rescheduled' end
    and a.start_at=p_starts_at and a.end_at=v_inspection.requested_end_at;
  if not found then return false; end if;
  perform 1 from public.properties p where p.organization_id=p_org and p.id=v_inspection.property_id and p.status='active';
  if not found then return false; end if;
  perform 1 from public.crm_customers c where c.organization_id=p_org and c.id=p_customer
    and c.phone=p_phone and c.status not in ('blocked','archived','opted_out','do_not_contact')
    and lower(coalesce(c.metadata->>'opted_out','false')) not in ('true','1')
    and lower(coalesce(c.metadata->>'whatsapp_opted_out','false')) not in ('true','1')
    and lower(coalesce(c.metadata->>'do_not_contact','false')) not in ('true','1');
  if not found then return false; end if;
  update public.real_estate_inspection_confirmations q set status='submitting',updated_at=clock_timestamp()
    where q.organization_id=p_org and q.inspection_id=p_inspection and q.customer_id=p_customer
    and q.appointment_id=v_inspection.canonical_appointment_id and q.property_id=v_inspection.property_id
    and q.starts_at=p_starts_at and q.timezone=p_timezone and q.status='held';
  return found;
end; $$;
revoke all on function public.claim_real_estate_inspection_confirmation(uuid,uuid,uuid,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.claim_real_estate_inspection_confirmation(uuid,uuid,uuid,timestamptz,text,text) to service_role;
commit;
