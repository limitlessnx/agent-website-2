-- Disposable only. C5 installs the experimental publisher and model schema first.
-- This variant uses the exact repository inspection FK and audited transition.
create function inspection_fixture.approve_audited(
  org uuid, request_id uuid, source_id uuid, property_id_input uuid,
  start_at timestamptz, end_at timestamptz, resource_id uuid, actor text, approved_binding jsonb
) returns uuid language plpgsql security invoker set search_path='' as $$
declare
  r public.real_estate_inspections;
  event_key text := 'real-estate-inspection:' || request_id::text || ':appointment-request';
  envelope jsonb;
  published_id uuid;
begin
  -- Preserve the existing organization > inspection > property lock order.
  perform public.assert_real_estate_mutation_scope(org,actor);
  select * into r from public.real_estate_inspections
  where organization_id=org and id=request_id for update;
  if not found then raise exception 'Inspection is not in organization'; end if;
  if r.customer_id is null or property_id_input is null or start_at is null
      or end_at is null or end_at<=start_at or resource_id is null then
    raise exception 'Validated subject, slot and resource required';
  end if;
  if approved_binding is null or approved_binding->>'organizationId' is distinct from org::text
      or approved_binding->>'resourceId' is distinct from resource_id::text
      or approved_binding->>'sourceSystemId' is distinct from source_id::text
      or coalesce(approved_binding->>'integrationId','')=''
      or coalesce(approved_binding->>'credentialGeneration','')=''
      or coalesce(approved_binding->>'providerSubject','')='' then
    raise exception 'Trusted approved connection binding required';
  end if;
  envelope := jsonb_build_object('inspectionId',request_id,'propertyId',property_id_input,
    'customerId',r.customer_id,'timezone',r.timezone,
    'requestedStart',to_char(start_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'requestedEnd',to_char(end_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'calendarResourceId',resource_id,'approvedBinding',approved_binding,'sourceIntent','real_estate_inspection');
  if r.status='booking_pending' and r.booking_request_event_id is not null then
    perform 1 from public.domain_events where organization_id=org and id=r.booking_request_event_id
      and idempotency_key=event_key and event_type='appointment.requested' and source='real_estate_inspection'
      and source_system_id=source_id and customer_id=r.customer_id and correlation_id=request_id and payload=envelope;
    if not found then raise exception 'Retry does not match approved operation'; end if;
    return r.booking_request_event_id;
  end if;
  if r.status<>'requested' or r.booking_request_event_id is not null or exists (
    select 1 from public.domain_events where organization_id=org and idempotency_key=event_key
  ) then raise exception 'Existing inspection state requires reconciliation'; end if;
  published_id := public.publish_system_event(org,source_id,'appointment.requested',envelope,
    p_customer_id=>r.customer_id,p_correlation_id=>request_id,p_idempotency_key=>event_key,
    p_source=>'real_estate_inspection');
  perform public.transition_real_estate_inspection_with_audit(org,request_id,'booking_pending',
    property_id_input,start_at,end_at,published_id,null,null,actor,null,null,actor);
  return published_id;
end;
$$;
