alter table public.gencouv_atlas_reports
 add column broadcast_kind text not null default 'performance'
 check(broadcast_kind in ('performance','campaign'));

create function public.gencouv_atlas_capture_campaign(p_update_id bigint,p_actor bigint,p_text text)
returns table(campaign_id bigint,version integer)
language plpgsql security invoker set search_path=public as $$
declare new_id bigint;
begin
 if p_update_id is null or p_update_id<=0 or p_actor is null or p_actor<=0
  or p_text is null or length(btrim(p_text))=0 or length(p_text)>3500 then return; end if;
 insert into public.gencouv_atlas_reports(source_update_id,source_chat_id,original_text,broadcast_kind)
 values(p_update_id,p_actor,p_text,'campaign')
 on conflict(source_update_id) do nothing returning id into new_id;
 if new_id is null then return; end if;
 insert into public.gencouv_atlas_report_audit(report_id,version,actor_id,action)
 values(new_id,1,p_actor,'campaign_capture');
 return query select new_id,1;
end; $$;

create function public.gencouv_atlas_campaign_audience_count()
returns table(eligible_count bigint)
language sql security invoker set search_path=public as $$
 select count(*) from public.gencouv_atlas_subscribers s
 where s.consent is true and s.consent_update_id is not null and s.telegram_blocked_at is null;
$$;

create function public.gencouv_atlas_claim_campaign_preview(p_id bigint default null)
returns setof public.gencouv_atlas_reports
language sql security invoker set search_path=public as $$
 update public.gencouv_atlas_reports r set preview_state='sending',preview_lease_at=now()
 where r.id=(
  select q.id from public.gencouv_atlas_reports q
  where q.broadcast_kind='campaign' and q.state='draft' and q.preview_state='pending'
   and (p_id is null or q.id=p_id)
  order by q.created_at,q.id for update skip locked limit 1
 ) returning r.*;
$$;

create function public.gencouv_atlas_campaign_control(p_id bigint,p_version integer,p_actor bigint,p_action text)
returns boolean language plpgsql security invoker set search_path=public as $$
declare r public.gencouv_atlas_reports;
begin
 if p_actor is null or p_actor<=0 or p_action not in ('approve','cancel') then return false; end if;
 select * into r from public.gencouv_atlas_reports where id=p_id and broadcast_kind='campaign' for update;
 if not found or r.version<>p_version then return false; end if;
 if p_action='cancel' and r.state in ('draft','approved') then
  update public.gencouv_atlas_reports set state='cancelled' where id=p_id;
 elsif p_action='approve' and r.state='draft' and r.preview_state='sent' then
  update public.gencouv_atlas_reports set state='approved',approved_by=p_actor,approved_at=now() where id=p_id;
  insert into public.gencouv_atlas_broadcast_deliveries(report_id,approval_version,chat_id,consent_version,interest)
   select p_id,p_version,s.chat_id,s.consent_update_id,s.interest
   from public.gencouv_atlas_subscribers s
   where s.consent is true and s.consent_update_id is not null and s.telegram_blocked_at is null
   on conflict(report_id,chat_id) do nothing;
 else
  return false;
 end if;
 insert into public.gencouv_atlas_report_audit(report_id,version,actor_id,action)
 values(p_id,p_version,p_actor,'campaign_'||p_action);
 return true;
end; $$;

create or replace function public.gencouv_atlas_report_control(p_id bigint,p_version integer,p_actor bigint,p_action text,p_commentary text default null,p_scheduled_at timestamptz default null)
returns boolean language plpgsql security invoker set search_path=public as $$
declare r public.gencouv_atlas_reports;
begin
 select * into r from public.gencouv_atlas_reports where id=p_id for update;
 if not found or r.version<>p_version or r.broadcast_kind<>'performance' then return false; end if;
 if p_action='cancel' and r.state in ('draft','approved') then
  update public.gencouv_atlas_reports set state='cancelled' where id=p_id;
 elsif p_action='approve' and r.state='draft' and r.preview_state='sent' then
  update public.gencouv_atlas_reports set state='approved',approved_by=p_actor,approved_at=now() where id=p_id;
  insert into public.gencouv_atlas_broadcast_deliveries(report_id,approval_version,chat_id,consent_version,interest)
   select p_id,p_version,s.chat_id,s.consent_update_id,s.interest from public.gencouv_atlas_subscribers s
   where s.consent and s.consent_update_id is not null and s.telegram_blocked_at is null
   on conflict(report_id,chat_id) do nothing;
 elsif p_action in ('edit','regenerate','schedule') and r.state='draft' then
  if p_action='edit' and (p_commentary is null or length(p_commentary)>100 or p_commentary ~ '[0-9%]') then return false; end if;
  if p_action='schedule' and (p_scheduled_at is null or p_scheduled_at<now() or p_scheduled_at>now()+interval '90 days') then return false; end if;
  update public.gencouv_atlas_reports set version=version+1,preview_state='pending',preview_lease_at=null,
   commentary=case when p_action='edit' then p_commentary when p_action='regenerate' then '' else commentary end,
   scheduled_at=case when p_action='schedule' then p_scheduled_at else scheduled_at end where id=p_id;
 else
  return false;
 end if;
 insert into public.gencouv_atlas_report_audit(report_id,version,actor_id,action) values(p_id,p_version,p_actor,p_action);
 return true;
end; $$;

drop function public.gencouv_atlas_authorize_broadcast(bigint);
create function public.gencouv_atlas_authorize_broadcast(p_id bigint)
returns table(authorized boolean,original_text text,commentary text,media_type text,media_file_id text,interest text,source_received_at timestamptz,broadcast_kind text)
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
  return query select false,null::text,null::text,null::text,null::text,null::text,null::timestamptz,null::text; return;
 end if;
 update public.gencouv_atlas_subscribers set last_marketing_at=now() where chat_id=d.chat_id;
 return query select true,r.original_text,r.commentary,r.media_type,r.media_file_id,d.interest,r.source_received_at,r.broadcast_kind;
end; $$;

create or replace function public.gencouv_atlas_claim_report_preview()
returns setof public.gencouv_atlas_reports
language sql security invoker set search_path=public as $$
 update public.gencouv_atlas_reports r set preview_state='sending',preview_lease_at=now()
 where r.id=(
  select q.id from public.gencouv_atlas_reports q
  where q.broadcast_kind='performance' and q.state='draft' and q.preview_state='pending'
  order by q.created_at,q.id for update skip locked limit 1
 ) returning r.*;
$$;

create or replace function public.gencouv_atlas_schedule_friday_for(p_now timestamptz)
returns boolean language plpgsql security invoker set search_path=public as $$
declare original public.gencouv_atlas_reports; recap_id bigint; friday date := (p_now at time zone 'UTC')::date; day_start timestamptz := friday::timestamp at time zone 'UTC';
begin
 if extract(dow from p_now at time zone 'UTC')<>5 or extract(hour from p_now at time zone 'UTC')<16 then return false; end if;
 select * into original from public.gencouv_atlas_reports r
 where r.broadcast_kind='performance' and r.friday_source_id is null and r.state='approved' and r.approved_at is not null
  and r.created_at<=p_now and r.created_at>=p_now-interval '7 days' and r.scheduled_at<=p_now
 order by r.created_at desc,r.id desc for update limit 1;
 if not found then return false; end if;
 if original.approved_at>=day_start or original.scheduled_at>=day_start then return false; end if;
 insert into public.gencouv_atlas_reports(source_update_id,source_chat_id,original_text,media_type,media_file_id,commentary,version,state,preview_state,scheduled_at,approved_by,approved_at,friday_source_id,friday_date,source_received_at,expires_at)
 values(null,original.source_chat_id,original.original_text,original.media_type,original.media_file_id,original.commentary,original.version,'approved','reused',p_now,original.approved_by,p_now,original.id,friday,original.created_at,day_start+interval '1 day')
 on conflict(friday_date) do nothing returning id into recap_id;
 if recap_id is null then return false; end if;
 insert into public.gencouv_atlas_report_audit(report_id,version,actor_id,action)
 values(recap_id,original.version,original.approved_by,'automatic_friday_recap');
 insert into public.gencouv_atlas_broadcast_deliveries(report_id,approval_version,chat_id,consent_version,interest)
 select recap_id,original.version,s.chat_id,s.consent_update_id,s.interest
 from public.gencouv_atlas_subscribers s
 where s.consent and s.consent_update_id is not null and s.telegram_blocked_at is null
  and not exists(select 1 from public.gencouv_atlas_broadcast_deliveries d where d.report_id=original.id and d.chat_id=s.chat_id and d.sent_at>=day_start)
 on conflict(report_id,chat_id) do nothing;
 return true;
end; $$;

revoke all on function public.gencouv_atlas_capture_campaign(bigint,bigint,text),public.gencouv_atlas_campaign_audience_count(),public.gencouv_atlas_claim_campaign_preview(bigint),public.gencouv_atlas_campaign_control(bigint,integer,bigint,text) from public,anon,authenticated;
grant execute on function public.gencouv_atlas_capture_campaign(bigint,bigint,text),public.gencouv_atlas_campaign_audience_count(),public.gencouv_atlas_claim_campaign_preview(bigint),public.gencouv_atlas_campaign_control(bigint,integer,bigint,text) to service_role;
revoke all on function public.gencouv_atlas_authorize_broadcast(bigint),public.gencouv_atlas_schedule_friday_for(timestamptz) from public,anon,authenticated;
grant execute on function public.gencouv_atlas_authorize_broadcast(bigint),public.gencouv_atlas_schedule_friday_for(timestamptz) to service_role;
