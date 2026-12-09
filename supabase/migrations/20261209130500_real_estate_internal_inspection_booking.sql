-- In-app bookings use the canonical appointment and tenant capacity guard, not a fake provider event.
begin;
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
commit;
