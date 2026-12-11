create table public.gencouv_atlas_operational_alerts (
 id bigint generated always as identity primary key,
 queue_name text not null,
 entry_id bigint not null,
 issue text not null check(issue in ('failed','uncertain')),
 state text not null default 'pending' check(state in ('pending','sending','sent','failed','uncertain')),
 attempts integer not null default 0,
 next_attempt_at timestamptz not null default now(),
 lease_at timestamptz,
 sent_at timestamptz,
 unique(queue_name,entry_id,issue)
);
alter table public.gencouv_atlas_operational_alerts enable row level security;
revoke all on public.gencouv_atlas_operational_alerts from public,anon,authenticated;
grant select,insert,update on public.gencouv_atlas_operational_alerts to service_role;
grant usage,select on sequence public.gencouv_atlas_operational_alerts_id_seq to service_role;
create index gencouv_atlas_outbox_issues on public.gencouv_atlas_outbox(update_id) where state in ('failed','uncertain');
create index gencouv_atlas_admin_notification_issues on public.gencouv_atlas_admin_notifications(update_id) where state in ('failed','uncertain');
create index gencouv_atlas_followup_issues on public.gencouv_atlas_followups(id) where state in ('failed','uncertain');
create index gencouv_atlas_broadcast_issues on public.gencouv_atlas_broadcast_deliveries(id) where state in ('failed','uncertain');
create index gencouv_atlas_preview_issues on public.gencouv_atlas_reports(id) where preview_state in ('failed','uncertain');

create function public.gencouv_atlas_collect_alerts() returns integer language plpgsql security invoker set search_path=public as $$
declare added integer;
begin
 insert into public.gencouv_atlas_operational_alerts(queue_name,entry_id,issue)
 select 'conversation',update_id,state from public.gencouv_atlas_outbox where state in ('failed','uncertain')
 union all select 'admin_notification',update_id,state from public.gencouv_atlas_admin_notifications where state in ('failed','uncertain')
 union all select 'followup',id,state from public.gencouv_atlas_followups where state in ('failed','uncertain')
 union all select 'broadcast',id,state from public.gencouv_atlas_broadcast_deliveries where state in ('failed','uncertain')
 union all select 'report_preview',id,preview_state from public.gencouv_atlas_reports where preview_state in ('failed','uncertain')
 on conflict(queue_name,entry_id,issue) do nothing;
 get diagnostics added=row_count;return added;
end; $$;
create function public.gencouv_atlas_claim_alert() returns setof public.gencouv_atlas_operational_alerts language sql security invoker set search_path=public as $$
 update public.gencouv_atlas_operational_alerts a set state='sending',attempts=attempts+1,lease_at=now()
 where a.id=(select q.id from public.gencouv_atlas_operational_alerts q where q.state='pending' and q.next_attempt_at<=now() order by q.id for update skip locked limit 1) returning a.*;
$$;
revoke all on function public.gencouv_atlas_collect_alerts(),public.gencouv_atlas_claim_alert() from public,anon,authenticated;
grant execute on function public.gencouv_atlas_collect_alerts(),public.gencouv_atlas_claim_alert() to service_role;
