-- Disposable model only. No production tables, grants, routing or delivery changes.
create schema inspection_fixture;
alter table public.domain_events add unique (organization_id,id);
create table inspection_fixture.requests (
  organization_id uuid not null, id uuid not null, customer_id uuid not null,
  status text not null default 'requested', event_id uuid,
  primary key (organization_id, id),
  foreign key (organization_id,event_id) references public.domain_events(organization_id,id)
);
insert into public.system_event_contracts(event_type,required_payload_keys)
values ('appointment.requested',array['inspectionId','requestedStart','requestedEnd','calendarResourceId']);

create function inspection_fixture.approve(
  org uuid, request_id uuid, source_id uuid, start_at timestamptz,
  end_at timestamptz, resource_id uuid
) returns uuid language plpgsql security invoker set search_path='' as $$
declare
  r inspection_fixture.requests;
  event_key text := 'real-estate-inspection:' || request_id::text || ':appointment-request';
  envelope jsonb;
  published_id uuid;
begin
  select * into r from inspection_fixture.requests
  where organization_id=org and id=request_id for update;
  if not found then raise exception 'Inspection is not in organization'; end if;
  if start_at is null or end_at is null or end_at<=start_at or resource_id is null then
    raise exception 'Validated slot and resource required';
  end if;
  envelope := jsonb_build_object('inspectionId',request_id,'requestedStart',extract(epoch from start_at),
    'requestedEnd',extract(epoch from end_at),'calendarResourceId',resource_id);
  if r.status='booking_pending' and r.event_id is not null then
    perform 1 from public.domain_events
    where organization_id=org and id=r.event_id and idempotency_key=event_key
      and event_type='appointment.requested' and source='real_estate_inspection'
      and source_system_id=source_id and customer_id=r.customer_id
      and correlation_id=request_id and payload=envelope;
    if not found then raise exception 'Retry does not match approved operation'; end if;
    return r.event_id;
  end if;
  if r.status<>'requested' or r.event_id is not null or exists (
    select 1 from public.domain_events where organization_id=org and idempotency_key=event_key
  ) then raise exception 'Existing inspection state requires reconciliation'; end if;
  published_id := public.publish_system_event(org,source_id,'appointment.requested',envelope,
    p_customer_id=>r.customer_id,p_correlation_id=>request_id,p_idempotency_key=>event_key,
    p_source=>'real_estate_inspection');
  update inspection_fixture.requests set status='booking_pending', event_id=published_id
  where organization_id=org and id=request_id;
  return published_id;
end;
$$;
