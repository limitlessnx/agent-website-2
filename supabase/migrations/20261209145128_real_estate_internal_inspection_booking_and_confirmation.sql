-- Scoped Maia inspection release. Does not enable WhatsApp or modify existing bookings.
set local lock_timeout = '4s';

-- In-app bookings use the canonical appointment and tenant capacity guard, not a fake provider event.

create function public.record_real_estate_internal_booking(
  p_organization_id uuid, p_inspection_id uuid, p_actor_id text, p_action text,
  p_property_id uuid, p_start_at timestamptz, p_end_at timestamptz
) returns public.real_estate_inspections
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  v_row public.real_estate_inspections%rowtype;
  v_appt public.appointments%rowtype;
  v_system uuid;
  v_next text;
  v_property_id uuid;
begin
  perform public.assert_real_estate_mutation_scope(p_organization_id,p_actor_id);
  if p_action is null or p_action not in ('confirm','reschedule','cancel') then raise exception 'Invalid in-app inspection action'; end if;
  select * into v_row from public.real_estate_inspections
    where organization_id=p_organization_id and id=p_inspection_id for update;
  if not found then raise exception 'Inspection was not found in this organization'; end if;
  if v_row.canonical_appointment_id is not null then
    select * into v_appt from public.appointments where organization_id=p_organization_id
      and id=v_row.canonical_appointment_id and customer_id=v_row.customer_id
      and correlation_id=v_row.id and provider='fluxknight_internal'
      and external_event_id is null and external_calendar_id is null and calendar_resource_id is null for update;
    if not found then raise exception 'Use the original booking method to change this inspection'; end if;
    -- Same form replay returns exactly the original state, without another appointment or audit.
    if p_action='confirm' and v_row.status='booked' and v_appt.status='confirmed'
      and v_row.property_id=p_property_id and v_appt.start_at=p_start_at and v_appt.end_at=p_end_at then return v_row; end if;
    if p_action='reschedule' and v_row.status='rescheduled' and v_appt.status='rescheduled'
      and v_appt.start_at=p_start_at and v_appt.end_at=p_end_at then return v_row; end if;
    if p_action='cancel' and v_row.status='cancelled' and v_appt.status='cancelled' then return v_row; end if;
  end if;
  if p_action='confirm' then
    if v_row.status not in ('requested','requested_verification','unavailable') or v_row.canonical_appointment_id is not null then
      raise exception 'Only an unbooked inspection request can be confirmed in Fluxknight';
    end if;
    -- Do not race a pending or previously started external booking.
    if v_row.booking_request_event_id is not null or v_row.appointment_external_event_id is not null then
      raise exception 'Resolve the existing calendar booking attempt before confirming in Fluxknight';
    end if;
  elsif v_appt.id is null or v_appt.status not in ('confirmed','rescheduled') or v_row.status not in ('booked','rescheduled') then
    raise exception 'Only an active in-app inspection booking can be changed here';
  end if;
  v_property_id:=case when p_action='confirm' then p_property_id else v_row.property_id end;
  if p_action<>'cancel' then
    if p_start_at is null or p_end_at is null or p_start_at<=clock_timestamp()
      or p_end_at<=p_start_at or p_end_at>p_start_at+interval '8 hours' then
      raise exception 'Choose a future start and an end within eight hours';
    end if;
    perform 1 from public.properties where organization_id=p_organization_id and id=v_property_id and status='active' for share;
    if not found then raise exception 'Select an active property in this workspace'; end if;
    perform 1 from public.crm_customers where organization_id=p_organization_id and id=v_row.customer_id and status not in ('blocked','archived') for share;
    if not found then raise exception 'A verified customer in this workspace is required'; end if;
  end if;
  if p_action='confirm' then
    select s.id into v_system from public.organization_systems s join public.system_catalog c on c.id=s.system_id
      where s.organization_id=p_organization_id and s.status='active'
      and c.slug in ('appointment-system','real-estate','limitless-realty')
      order by (c.slug='appointment-system') desc,s.id limit 1 for share of s;
    if v_system is null then raise exception 'An active booking or real-estate system is required'; end if;
    insert into public.appointments (organization_id,customer_id,appointment_system_id,correlation_id,status,title,start_at,end_at,timezone,provider,metadata)
      values (p_organization_id,v_row.customer_id,v_system,v_row.id,'confirmed','Property inspection',p_start_at,p_end_at,v_row.timezone,'fluxknight_internal',jsonb_build_object('inspectionId',v_row.id,'confirmation_mode','internal'))
      returning * into v_appt;
    v_next:='booked';
  elsif p_action='reschedule' then
    update public.appointments set start_at=p_start_at,end_at=p_end_at,status='rescheduled',updated_at=clock_timestamp()
      where organization_id=p_organization_id and id=v_appt.id returning * into v_appt;
    v_next:='rescheduled';
  else
    update public.appointments set status='cancelled',updated_at=clock_timestamp()
      where organization_id=p_organization_id and id=v_appt.id returning * into v_appt;
    v_next:='cancelled';
  end if;
  update public.real_estate_inspections set status=v_next, property_id=v_property_id,
    property_verification_status=case when v_property_id is not null then 'verified' else property_verification_status end,
    canonical_appointment_id=v_appt.id,requested_start_at=v_appt.start_at,requested_end_at=v_appt.end_at,
    approved_by=case when p_action='confirm' then btrim(p_actor_id) else approved_by end,
    approved_at=case when p_action='confirm' then clock_timestamp() else approved_at end,
    unavailable_reason=null, metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('confirmation_mode','internal'),
    updated_at=clock_timestamp()
    where organization_id=p_organization_id and id=p_inspection_id returning * into v_row;
  insert into public.audit_logs(organization_id,action,resource_type,resource_id,metadata)
    values(p_organization_id,'real_estate.inspection.internal_'||p_action,'real_estate_inspection',v_row.id::text,
      jsonb_build_object('actor_id',btrim(p_actor_id),'appointment_id',v_appt.id,'status',v_next,'client_notification','not_sent'));
  return v_row;
end;
$$;
revoke all on function public.record_real_estate_internal_booking(uuid,uuid,text,text,uuid,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.record_real_estate_internal_booking(uuid,uuid,text,text,uuid,timestamptz,timestamptz) to service_role;

-- Default-held outbox. Only an explicitly authorized single-record pilot may claim it.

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
