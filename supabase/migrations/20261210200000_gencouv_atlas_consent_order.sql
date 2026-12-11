-- Consent has its own ordering, independent of unrelated later messages. An
-- out-of-order unsubscribe must not be lost behind a newer menu interaction.
alter table public.gencouv_atlas_subscribers add column if not exists consent_update_id bigint;
alter table public.gencouv_atlas_subscribers add column if not exists telegram_username text;
alter table public.gencouv_atlas_subscribers add column if not exists handover_status text not null default 'none' check(handover_status in ('none','requested','resolved'));
alter table public.gencouv_atlas_subscribers add column if not exists handover_requested_at timestamptz;
alter table public.gencouv_atlas_subscribers add column if not exists telegram_blocked_at timestamptz;
alter table public.gencouv_atlas_subscribers add column if not exists followup_preference text not null default 'standard' check(followup_preference in ('standard','performance_only'));
alter table public.gencouv_atlas_subscribers add column if not exists preference_update_id bigint;
alter table public.gencouv_atlas_subscribers add column if not exists preference_updated_at timestamptz;
alter table public.gencouv_atlas_subscribers add column if not exists community_status text not null default 'unknown' check(community_status in ('unknown','member','not_member'));
update public.gencouv_atlas_subscribers
set consent_update_id = last_update_id
where consent_updated_at is not null and consent_update_id is null;

create table if not exists public.gencouv_atlas_admin_notifications (
 update_id bigint primary key,
 chat_id bigint not null references public.gencouv_atlas_subscribers(chat_id),
 event_kind text not null check (event_kind in ('onboarding_started','funded_reported','connected_reported','human_requested','mentorship_requested','bot_requested')),
 state text not null default 'pending' check (state in ('pending','sending','sent','failed','uncertain')),
 attempts integer not null default 0,
 next_attempt_at timestamptz not null default now(),
 lease_at timestamptz,
 sent_at timestamptz
);
alter table public.gencouv_atlas_admin_notifications enable row level security;
revoke all on public.gencouv_atlas_admin_notifications from public, anon, authenticated;
grant select,insert,update on public.gencouv_atlas_admin_notifications to service_role;
create index if not exists gencouv_atlas_admin_notifications_pending on public.gencouv_atlas_admin_notifications(next_attempt_at) where state='pending';
create unique index if not exists gencouv_atlas_admin_milestones_once on public.gencouv_atlas_admin_notifications(chat_id,event_kind) where event_kind in ('onboarding_started','funded_reported','connected_reported');

create table if not exists public.gencouv_atlas_interactions (
 update_id bigint primary key,
 chat_id bigint not null references public.gencouv_atlas_subscribers(chat_id),
 action text not null,
 created_at timestamptz not null default now()
);
alter table public.gencouv_atlas_interactions enable row level security;
revoke all on public.gencouv_atlas_interactions from public,anon,authenticated;
grant select,insert on public.gencouv_atlas_interactions to service_role;
create index if not exists gencouv_atlas_interactions_recent on public.gencouv_atlas_interactions(chat_id,created_at desc);
create table if not exists public.gencouv_atlas_handover_audit (
 id bigint generated always as identity primary key,
 chat_id bigint not null references public.gencouv_atlas_subscribers(chat_id),
 actor text not null,
 action text not null check(action='resolved'),
 created_at timestamptz not null default now()
);
alter table public.gencouv_atlas_handover_audit enable row level security;
revoke all on public.gencouv_atlas_handover_audit from public,anon,authenticated;
grant select,insert on public.gencouv_atlas_handover_audit to service_role;
grant usage,select on sequence public.gencouv_atlas_handover_audit_id_seq to service_role;
create table if not exists public.gencouv_atlas_rate_limits (
 chat_id bigint primary key,
 window_started_at timestamptz not null,
 interactions integer not null
);
alter table public.gencouv_atlas_rate_limits enable row level security;
revoke all on public.gencouv_atlas_rate_limits from public,anon,authenticated;
grant select,insert,update on public.gencouv_atlas_rate_limits to service_role;

drop function if exists public.gencouv_atlas_enqueue(bigint,text,text,bigint,boolean,text,text,jsonb);
create function public.gencouv_atlas_enqueue(p_chat_id bigint,p_name text,p_source text,p_update_id bigint,p_consent boolean,p_interest text,p_stage text,p_payload jsonb,p_event text default null,p_username text default null,p_action text default 'question',p_preference text default null)
returns boolean language plpgsql security invoker set search_path=public as $$
declare captured boolean; window_count integer;
begin
 -- A previously enqueued update is always a replay, including after opt-out.
 if exists (select 1 from public.gencouv_atlas_outbox where update_id=p_update_id) then return false; end if;
 insert into public.gencouv_atlas_rate_limits(chat_id,window_started_at,interactions) values(p_chat_id,now(),1)
 on conflict(chat_id) do update set
  window_started_at=case when gencouv_atlas_rate_limits.window_started_at<=now()-interval '1 minute' then now() else gencouv_atlas_rate_limits.window_started_at end,
  interactions=case when gencouv_atlas_rate_limits.window_started_at<=now()-interval '1 minute' then 1 else gencouv_atlas_rate_limits.interactions+1 end
 returning interactions into window_count;
 -- Apply stop requests under load, but do not create unlimited outbound replies.
 if window_count>30 then
  if p_consent=false then
   update public.gencouv_atlas_subscribers set consent=false,consent_updated_at=now(),consent_update_id=p_update_id
   where chat_id=p_chat_id and (consent_update_id is null or consent_update_id<p_update_id);
  end if;
  if p_preference='performance_only' then
   update public.gencouv_atlas_subscribers set followup_preference=p_preference,preference_update_id=p_update_id,preference_updated_at=now()
   where chat_id=p_chat_id and (preference_update_id is null or preference_update_id<p_update_id);
  end if;
  return false;
 end if;
 captured := public.gencouv_atlas_capture(p_chat_id,p_name,p_source,p_update_id,null,p_interest);
 if p_consent is not null then
   update public.gencouv_atlas_subscribers
     set consent=p_consent, consent_updated_at=now(), consent_update_id=p_update_id
     where chat_id=p_chat_id and (consent_update_id is null or consent_update_id<p_update_id);
 end if;
 if p_preference in ('standard','performance_only') then
   update public.gencouv_atlas_subscribers set followup_preference=p_preference,preference_update_id=p_update_id,preference_updated_at=now()
   where chat_id=p_chat_id and (preference_update_id is null or preference_update_id<p_update_id);
 end if;
 if not captured then return false; end if;
 update public.gencouv_atlas_subscribers set telegram_username=case when p_username ~ '^[A-Za-z0-9_]{1,32}$' then p_username else null end,telegram_blocked_at=null where chat_id=p_chat_id;
 insert into public.gencouv_atlas_interactions(update_id,chat_id,action) values(p_update_id,p_chat_id,
  case when p_action in ('start','strategies','nexus','ironclad','onboarding','register','account','funding','connect','connected','subscribe','unsubscribe','preferences','pref_standard','pref_performance','performance','support','request_bot','request_mentorship') then p_action else 'question' end) on conflict do nothing;
 -- A menu revisit must not erase a later customer-reported milestone.
 update public.gencouv_atlas_subscribers set stage=p_stage
 where chat_id=p_chat_id and p_stage is not null
   and case p_stage when 'onboarding_started' then 1 when 'registration_started' then 2 when 'account_reported' then 3 when 'account_ready_reported' then 4 when 'funded_reported' then 5 when 'connected_reported' then 6 else -1 end
   >= case stage when 'onboarding_started' then 1 when 'registration_started' then 2 when 'account_reported' then 3 when 'account_ready_reported' then 4 when 'funded_reported' then 5 when 'connected_reported' then 6 else 0 end;
 insert into public.gencouv_atlas_outbox(update_id,chat_id,payload) values(p_update_id,p_chat_id,p_payload) on conflict do nothing;
 if p_stage in ('onboarding_started','funded_reported','connected_reported') then
   insert into public.gencouv_atlas_admin_notifications(update_id,chat_id,event_kind)
   values(p_update_id,p_chat_id,p_stage) on conflict do nothing;
 end if;
 if p_event in ('human_requested','mentorship_requested','bot_requested') then
   insert into public.gencouv_atlas_admin_notifications(update_id,chat_id,event_kind)
   values(p_update_id,p_chat_id,p_event) on conflict do nothing;
 end if;
 if p_event='human_requested' then update public.gencouv_atlas_subscribers set handover_status='requested',handover_requested_at=now() where chat_id=p_chat_id; end if;
 return true;
end; $$;
revoke all on function public.gencouv_atlas_enqueue(bigint,text,text,bigint,boolean,text,text,jsonb,text,text,text,text) from public, anon, authenticated;
grant execute on function public.gencouv_atlas_enqueue(bigint,text,text,bigint,boolean,text,text,jsonb,text,text,text,text) to service_role;

create or replace function public.gencouv_atlas_claim_admin_notification()
returns setof public.gencouv_atlas_admin_notifications language sql security invoker set search_path=public as $$
 update public.gencouv_atlas_admin_notifications n set state='sending',attempts=attempts+1,lease_at=now()
 where n.update_id=(select q.update_id from public.gencouv_atlas_admin_notifications q where q.state='pending' and q.next_attempt_at<=now() order by q.next_attempt_at,q.update_id for update skip locked limit 1)
 returning n.*;
$$;
revoke all on function public.gencouv_atlas_claim_admin_notification() from public, anon, authenticated;
grant execute on function public.gencouv_atlas_claim_admin_notification() to service_role;

create or replace function public.gencouv_atlas_resolve_handover(p_chat_id bigint,p_actor text)
returns boolean language plpgsql security invoker set search_path=public as $$
declare changed integer;
begin
 if p_actor is null or length(btrim(p_actor))=0 or length(p_actor)>200 then return false; end if;
 update public.gencouv_atlas_subscribers set handover_status='resolved' where chat_id=p_chat_id and handover_status='requested';
 get diagnostics changed = row_count;
 if changed=0 then return false; end if;
 insert into public.gencouv_atlas_handover_audit(chat_id,actor,action) values(p_chat_id,p_actor,'resolved');
 return true;
end; $$;
revoke all on function public.gencouv_atlas_resolve_handover(bigint,text) from public,anon,authenticated;
grant execute on function public.gencouv_atlas_resolve_handover(bigint,text) to service_role;

create function public.gencouv_atlas_mark_blocked(p_chat_id bigint,p_lease_at timestamptz)
returns void language sql security invoker set search_path=public as $$
 update public.gencouv_atlas_subscribers set telegram_blocked_at=now()
 where chat_id=p_chat_id and p_lease_at is not null and last_seen_at<=p_lease_at;
$$;
revoke all on function public.gencouv_atlas_mark_blocked(bigint,timestamptz) from public,anon,authenticated;
grant execute on function public.gencouv_atlas_mark_blocked(bigint,timestamptz) to service_role;
