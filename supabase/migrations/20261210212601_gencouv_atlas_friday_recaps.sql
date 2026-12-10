alter table public.gencouv_atlas_reports alter column source_update_id drop not null;
alter table public.gencouv_atlas_reports add column friday_source_id bigint references public.gencouv_atlas_reports(id);
alter table public.gencouv_atlas_reports add column friday_date date unique;
alter table public.gencouv_atlas_reports add column source_received_at timestamptz;
alter table public.gencouv_atlas_reports add column expires_at timestamptz;
alter table public.gencouv_atlas_reports drop constraint gencouv_atlas_reports_preview_state_check;
alter table public.gencouv_atlas_reports add constraint gencouv_atlas_reports_preview_state_check check(preview_state in ('pending','sending','sent','failed','uncertain','reused'));

-- A Friday recap reuses the already approved immutable report, never an
-- unapproved or future-scheduled report. One recap per UTC Friday; stale
-- reports and subscribers already sent the original that Friday are excluded.
create function public.gencouv_atlas_schedule_friday_for(p_now timestamptz) returns boolean language plpgsql security invoker set search_path=public as $$
declare original public.gencouv_atlas_reports; recap_id bigint; friday date := (p_now at time zone 'UTC')::date; day_start timestamptz := friday::timestamp at time zone 'UTC';
begin
 if extract(dow from p_now at time zone 'UTC')<>5 or extract(hour from p_now at time zone 'UTC')<16 then return false; end if;
 select * into original from public.gencouv_atlas_reports r
 where r.friday_source_id is null and r.state='approved' and r.approved_at is not null
   and r.created_at<=p_now and r.created_at>=p_now-interval '7 days' and r.scheduled_at<=p_now
 order by r.created_at desc,r.id desc for update limit 1;
 if not found then return false; end if;
 -- If today's report is already scheduled for today, its ordinary broadcast is
 -- the Friday update. Do not create a second campaign for it.
 if original.approved_at>=day_start or original.scheduled_at>=day_start then return false; end if;
 insert into public.gencouv_atlas_reports(source_update_id,source_chat_id,original_text,media_type,media_file_id,commentary,version,state,preview_state,scheduled_at,approved_by,approved_at,friday_source_id,friday_date,source_received_at,expires_at)
 values(null,original.source_chat_id,original.original_text,original.media_type,original.media_file_id,original.commentary,original.version,'approved','reused',p_now,original.approved_by,p_now,original.id,friday,original.created_at,day_start+interval '1 day')
 on conflict(friday_date) do nothing returning id into recap_id;
 if recap_id is null then return false; end if;
 insert into public.gencouv_atlas_report_audit(report_id,version,actor_id,action) values(recap_id,original.version,original.approved_by,'automatic_friday_recap');
 insert into public.gencouv_atlas_broadcast_deliveries(report_id,approval_version,chat_id,consent_version,interest)
 select recap_id,original.version,s.chat_id,s.consent_update_id,s.interest from public.gencouv_atlas_subscribers s
 where s.consent and s.consent_update_id is not null and s.telegram_blocked_at is null
  and not exists(select 1 from public.gencouv_atlas_broadcast_deliveries d where d.report_id=original.id and d.chat_id=s.chat_id and d.sent_at>=day_start)
 on conflict(report_id,chat_id) do nothing;
 return true;
end; $$;
create function public.gencouv_atlas_schedule_friday() returns boolean language sql security invoker set search_path=public as $$
 select public.gencouv_atlas_schedule_friday_for(now());
$$;

create function public.gencouv_atlas_cancel_recaps() returns trigger language plpgsql security invoker set search_path=public as $$
begin
 if new.state='cancelled' and old.state<>'cancelled' then
  with cancelled as (update public.gencouv_atlas_reports set state='cancelled' where friday_source_id=new.id and state='approved' returning id,version)
  insert into public.gencouv_atlas_report_audit(report_id,version,actor_id,action) select id,version,new.approved_by,'source_cancelled' from cancelled;
 end if;
 return new;
end; $$;
create trigger gencouv_atlas_cancel_recaps after update of state on public.gencouv_atlas_reports for each row execute function public.gencouv_atlas_cancel_recaps();

create or replace function public.gencouv_atlas_claim_broadcast() returns setof public.gencouv_atlas_broadcast_deliveries language sql security invoker set search_path=public as $$
 update public.gencouv_atlas_broadcast_deliveries d set state='sending',lease_at=now(),attempts=attempts+1
 where d.id=(select q.id from public.gencouv_atlas_broadcast_deliveries q join public.gencouv_atlas_reports r on r.id=q.report_id join public.gencouv_atlas_subscribers s on s.chat_id=q.chat_id
  where q.state='pending' and q.next_attempt_at<=now() and r.state='approved' and r.version=q.approval_version and r.scheduled_at<=now() and (r.expires_at is null or r.expires_at>now())
   and s.consent and s.consent_update_id=q.consent_version and s.telegram_blocked_at is null and (s.last_marketing_at is null or s.last_marketing_at<=now()-interval '24 hours')
  order by q.id for update of q skip locked limit 1) returning d.*;
$$;
drop function public.gencouv_atlas_authorize_broadcast(bigint);
create function public.gencouv_atlas_authorize_broadcast(p_id bigint)
returns table(authorized boolean,original_text text,commentary text,media_type text,media_file_id text,interest text,source_received_at timestamptz)
language plpgsql security invoker set search_path=public as $$
declare d public.gencouv_atlas_broadcast_deliveries; r public.gencouv_atlas_reports; s public.gencouv_atlas_subscribers;
begin
 select * into d from public.gencouv_atlas_broadcast_deliveries where id=p_id and state='sending';
 if not found then return; end if;
 select * into r from public.gencouv_atlas_reports where id=d.report_id for share;
 select * into s from public.gencouv_atlas_subscribers where chat_id=d.chat_id for update;
 if not found or r.state<>'approved' or r.version<>d.approval_version or r.scheduled_at>now() or (r.expires_at is not null and r.expires_at<=now())
  or not s.consent or s.consent_update_id is distinct from d.consent_version or s.telegram_blocked_at is not null
  or (s.last_marketing_at is not null and s.last_marketing_at>now()-interval '24 hours') then
  return query select false,null::text,null::text,null::text,null::text,null::text,null::timestamptz; return;
 end if;
 update public.gencouv_atlas_subscribers set last_marketing_at=now() where chat_id=d.chat_id;
 return query select true,r.original_text,r.commentary,r.media_type,r.media_file_id,d.interest,r.source_received_at;
end; $$;
create or replace function public.gencouv_atlas_reconcile_broadcasts() returns integer language plpgsql security invoker set search_path=public as $$
declare changed integer;
begin
 update public.gencouv_atlas_broadcast_deliveries d set state='skipped'
 where d.state='pending' and (exists(select 1 from public.gencouv_atlas_reports r where r.id=d.report_id and (r.state='cancelled' or (r.expires_at is not null and r.expires_at<=now())))
  or not exists(select 1 from public.gencouv_atlas_subscribers s where s.chat_id=d.chat_id and s.consent and s.consent_update_id=d.consent_version and s.telegram_blocked_at is null));
 get diagnostics changed = row_count; return changed;
end; $$;
revoke all on function public.gencouv_atlas_schedule_friday_for(timestamptz),public.gencouv_atlas_schedule_friday(),public.gencouv_atlas_cancel_recaps(),public.gencouv_atlas_authorize_broadcast(bigint) from public,anon,authenticated;
grant execute on function public.gencouv_atlas_schedule_friday_for(timestamptz),public.gencouv_atlas_schedule_friday(),public.gencouv_atlas_cancel_recaps(),public.gencouv_atlas_authorize_broadcast(bigint) to service_role;
