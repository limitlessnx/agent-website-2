create table public.gencouv_atlas_reports (
 id bigint generated always as identity primary key,
 source_update_id bigint not null unique,
 source_chat_id bigint not null,
 original_text text not null check(length(original_text)>0),
 media_type text check(media_type in ('photo','video')),
 media_file_id text,
 commentary text not null default '',
 version integer not null default 1,
 state text not null default 'draft' check(state in ('draft','approved','cancelled')),
 preview_state text not null default 'pending' check(preview_state in ('pending','sending','sent','failed','uncertain')),
 preview_lease_at timestamptz,
 scheduled_at timestamptz not null default now(),
 approved_by bigint,
 approved_at timestamptz,
 summary_state text not null default 'pending' check(summary_state in ('pending','sending','sent','failed','uncertain')),
 summary_lease_at timestamptz,
 created_at timestamptz not null default now(),
 check((media_type is null and media_file_id is null) or (media_type is not null and media_file_id is not null))
);
create table public.gencouv_atlas_report_audit (
 id bigint generated always as identity primary key,
 report_id bigint not null references public.gencouv_atlas_reports(id),
 version integer not null,
 actor_id bigint not null,
 action text not null,
 created_at timestamptz not null default now()
);
create table public.gencouv_atlas_broadcast_deliveries (
 id bigint generated always as identity primary key,
 report_id bigint not null references public.gencouv_atlas_reports(id),
 approval_version integer not null,
 chat_id bigint not null references public.gencouv_atlas_subscribers(chat_id),
 consent_version bigint not null,
 interest text,
 state text not null default 'pending' check(state in ('pending','sending','sent','failed','uncertain','skipped')),
 attempts integer not null default 0,
 next_attempt_at timestamptz not null default now(),
 lease_at timestamptz,
 sent_at timestamptz,
 unique(report_id,chat_id)
);
alter table public.gencouv_atlas_reports enable row level security;
alter table public.gencouv_atlas_report_audit enable row level security;
alter table public.gencouv_atlas_broadcast_deliveries enable row level security;
revoke all on public.gencouv_atlas_reports,public.gencouv_atlas_report_audit,public.gencouv_atlas_broadcast_deliveries from public,anon,authenticated;
grant select,insert,update on public.gencouv_atlas_reports,public.gencouv_atlas_report_audit,public.gencouv_atlas_broadcast_deliveries to service_role;
grant usage,select on sequence public.gencouv_atlas_reports_id_seq,public.gencouv_atlas_report_audit_id_seq,public.gencouv_atlas_broadcast_deliveries_id_seq to service_role;
create index gencouv_atlas_broadcast_pending on public.gencouv_atlas_broadcast_deliveries(next_attempt_at,id) where state='pending';

create function public.gencouv_atlas_capture_report(p_update_id bigint,p_source_chat bigint,p_actor bigint,p_text text,p_media_type text,p_media_file_id text)
returns boolean language plpgsql security invoker set search_path=public as $$
declare report_id bigint;
begin
 if p_text is null or length(btrim(p_text))=0 or length(p_text)>(case when p_media_type is null then 3100 else 600 end) then return false; end if;
 if p_media_type is not null and (p_media_type not in ('photo','video') or p_media_file_id is null or length(p_media_file_id)>256) then return false; end if;
 if p_media_type is null and p_media_file_id is not null then return false; end if;
 insert into public.gencouv_atlas_reports(source_update_id,source_chat_id,original_text,media_type,media_file_id)
 values(p_update_id,p_source_chat,p_text,p_media_type,p_media_file_id) on conflict(source_update_id) do nothing returning id into report_id;
 if report_id is null then return false; end if;
 insert into public.gencouv_atlas_report_audit(report_id,version,actor_id,action) values(report_id,1,p_actor,'capture');
 return true;
end; $$;

create function public.gencouv_atlas_report_control(p_id bigint,p_version integer,p_actor bigint,p_action text,p_commentary text default null,p_scheduled_at timestamptz default null)
returns boolean language plpgsql security invoker set search_path=public as $$
declare r public.gencouv_atlas_reports;
begin
 select * into r from public.gencouv_atlas_reports where id=p_id for update;
 if not found or r.version<>p_version then return false; end if;
 if p_action='cancel' and r.state in ('draft','approved') then
   update public.gencouv_atlas_reports set state='cancelled' where id=p_id;
 elsif p_action='approve' and r.state='draft' and r.preview_state='sent' then
   update public.gencouv_atlas_reports set state='approved',approved_by=p_actor,approved_at=now() where id=p_id;
   insert into public.gencouv_atlas_broadcast_deliveries(report_id,approval_version,chat_id,consent_version,interest)
    select p_id,p_version,s.chat_id,s.consent_update_id,s.interest from public.gencouv_atlas_subscribers s where s.consent and s.consent_update_id is not null and s.telegram_blocked_at is null
    on conflict(report_id,chat_id) do nothing;
 elsif p_action in ('edit','regenerate','schedule') and r.state='draft' then
   if p_action='edit' and (p_commentary is null or length(p_commentary)>100 or p_commentary ~ '[0-9%]') then return false; end if;
   if p_action='schedule' and (p_scheduled_at is null or p_scheduled_at<now() or p_scheduled_at>now()+interval '90 days') then return false; end if;
   update public.gencouv_atlas_reports set version=version+1,preview_state='pending',preview_lease_at=null,
    commentary=case when p_action='edit' then p_commentary when p_action='regenerate' then '' else commentary end,
    scheduled_at=case when p_action='schedule' then p_scheduled_at else scheduled_at end where id=p_id;
 else return false;
 end if;
 insert into public.gencouv_atlas_report_audit(report_id,version,actor_id,action) values(p_id,p_version,p_actor,p_action);
 return true;
end; $$;

create function public.gencouv_atlas_claim_report_preview() returns setof public.gencouv_atlas_reports language sql security invoker set search_path=public as $$
 update public.gencouv_atlas_reports r set preview_state='sending',preview_lease_at=now()
 where r.id=(select q.id from public.gencouv_atlas_reports q where q.state='draft' and q.preview_state='pending' order by q.created_at,q.id for update skip locked limit 1) returning r.*;
$$;
create function public.gencouv_atlas_claim_broadcast() returns setof public.gencouv_atlas_broadcast_deliveries language sql security invoker set search_path=public as $$
 update public.gencouv_atlas_broadcast_deliveries d set state='sending',lease_at=now(),attempts=attempts+1
 where d.id=(select q.id from public.gencouv_atlas_broadcast_deliveries q join public.gencouv_atlas_reports r on r.id=q.report_id join public.gencouv_atlas_subscribers s on s.chat_id=q.chat_id
  where q.state='pending' and q.next_attempt_at<=now() and r.state='approved' and r.version=q.approval_version and r.scheduled_at<=now()
   and s.consent and s.consent_update_id=q.consent_version and s.telegram_blocked_at is null and (s.last_marketing_at is null or s.last_marketing_at<=now()-interval '24 hours')
  order by q.id for update of q skip locked limit 1) returning d.*;
$$;
create function public.gencouv_atlas_authorize_broadcast(p_id bigint)
returns table(authorized boolean,original_text text,commentary text,media_type text,media_file_id text,interest text)
language plpgsql security invoker set search_path=public as $$
declare d public.gencouv_atlas_broadcast_deliveries; r public.gencouv_atlas_reports; s public.gencouv_atlas_subscribers;
begin
 select * into d from public.gencouv_atlas_broadcast_deliveries where id=p_id and state='sending';
 if not found then return; end if;
 select * into r from public.gencouv_atlas_reports where id=d.report_id for share;
 select * into s from public.gencouv_atlas_subscribers where chat_id=d.chat_id for update;
 if not found or r.state<>'approved' or r.version<>d.approval_version or r.scheduled_at>now()
  or not s.consent or s.consent_update_id is distinct from d.consent_version or s.telegram_blocked_at is not null
  or (s.last_marketing_at is not null and s.last_marketing_at>now()-interval '24 hours') then
  return query select false,null::text,null::text,null::text,null::text,null::text; return;
 end if;
 update public.gencouv_atlas_subscribers set last_marketing_at=now() where chat_id=d.chat_id;
 return query select true,r.original_text,r.commentary,r.media_type,r.media_file_id,d.interest;
end; $$;
create function public.gencouv_atlas_reconcile_broadcasts() returns integer language plpgsql security invoker set search_path=public as $$
declare changed integer;
begin
 update public.gencouv_atlas_broadcast_deliveries d set state='skipped'
 where d.state='pending' and (exists(select 1 from public.gencouv_atlas_reports r where r.id=d.report_id and r.state='cancelled')
  or not exists(select 1 from public.gencouv_atlas_subscribers s where s.chat_id=d.chat_id and s.consent and s.consent_update_id=d.consent_version and s.telegram_blocked_at is null));
 get diagnostics changed = row_count; return changed;
end; $$;
create function public.gencouv_atlas_claim_broadcast_summary() returns setof public.gencouv_atlas_reports language sql security invoker set search_path=public as $$
 update public.gencouv_atlas_reports r set summary_state='sending',summary_lease_at=now()
 where r.id=(select q.id from public.gencouv_atlas_reports q where q.approved_at is not null and q.summary_state='pending' and (q.state='cancelled' or q.scheduled_at<=now())
  and not exists(select 1 from public.gencouv_atlas_broadcast_deliveries d where d.report_id=q.id and d.state in ('pending','sending'))
  order by q.approved_at,q.id for update skip locked limit 1) returning r.*;
$$;
create function public.gencouv_atlas_broadcast_summary(p_id bigint) returns jsonb language sql security invoker set search_path=public as $$
 select jsonb_build_object('recipients',count(*),'accepted',count(*) filter(where state='sent'),'failed',count(*) filter(where state='failed'),'uncertain',count(*) filter(where state='uncertain'),'skipped',count(*) filter(where state='skipped'))
 from public.gencouv_atlas_broadcast_deliveries where report_id=p_id;
$$;
revoke all on function public.gencouv_atlas_capture_report(bigint,bigint,bigint,text,text,text),public.gencouv_atlas_report_control(bigint,integer,bigint,text,text,timestamptz),public.gencouv_atlas_claim_report_preview(),public.gencouv_atlas_claim_broadcast(),public.gencouv_atlas_authorize_broadcast(bigint),public.gencouv_atlas_reconcile_broadcasts(),public.gencouv_atlas_claim_broadcast_summary(),public.gencouv_atlas_broadcast_summary(bigint) from public,anon,authenticated;
grant execute on function public.gencouv_atlas_capture_report(bigint,bigint,bigint,text,text,text),public.gencouv_atlas_report_control(bigint,integer,bigint,text,text,timestamptz),public.gencouv_atlas_claim_report_preview(),public.gencouv_atlas_claim_broadcast(),public.gencouv_atlas_authorize_broadcast(bigint),public.gencouv_atlas_reconcile_broadcasts(),public.gencouv_atlas_claim_broadcast_summary(),public.gencouv_atlas_broadcast_summary(bigint) to service_role;
