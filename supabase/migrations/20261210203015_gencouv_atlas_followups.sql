alter table public.gencouv_atlas_subscribers add column if not exists last_marketing_at timestamptz;

create table public.gencouv_atlas_followups (
 id bigint generated always as identity primary key,
 chat_id bigint not null references public.gencouv_atlas_subscribers(chat_id),
 consent_version bigint not null,
 preference_version bigint not null default -1,
 kind text not null check(kind in ('day1','day3','day7')),
 due_at timestamptz not null,
 state text not null default 'pending' check(state in ('pending','sending','sent','failed','uncertain','skipped')),
 attempts integer not null default 0,
 next_attempt_at timestamptz not null default now(),
 lease_at timestamptz,
 sent_at timestamptz,
 unique(chat_id,consent_version,preference_version,kind)
);
alter table public.gencouv_atlas_followups enable row level security;
revoke all on public.gencouv_atlas_followups from public, anon, authenticated;
grant select,insert,update on public.gencouv_atlas_followups to service_role;
grant usage,select on sequence public.gencouv_atlas_followups_id_seq to service_role;
create index gencouv_atlas_followups_pending on public.gencouv_atlas_followups(due_at,next_attempt_at) where state='pending';

create function public.gencouv_atlas_schedule_followups() returns integer language plpgsql security invoker set search_path=public as $$
declare inserted integer;
begin
 insert into public.gencouv_atlas_followups(chat_id,consent_version,preference_version,kind,due_at)
 select s.chat_id,s.consent_update_id,coalesce(s.preference_update_id,-1),v.kind,greatest(s.consent_updated_at,coalesce(s.preference_updated_at,s.consent_updated_at))+v.delay
 from public.gencouv_atlas_subscribers s
 cross join (values ('day1',interval '1 day'),('day3',interval '3 days'),('day7',interval '7 days')) v(kind,delay)
 where s.consent and s.consent_update_id is not null and s.consent_updated_at is not null and s.followup_preference='standard'
   and s.stage <> 'connected_reported' and s.telegram_blocked_at is null and greatest(s.consent_updated_at,coalesce(s.preference_updated_at,s.consent_updated_at))+v.delay<=now()
 on conflict(chat_id,consent_version,preference_version,kind) do nothing;
 get diagnostics inserted = row_count;
 return inserted;
end; $$;

create function public.gencouv_atlas_claim_followup() returns setof public.gencouv_atlas_followups language sql security invoker set search_path=public as $$
 update public.gencouv_atlas_followups f set state='sending',attempts=attempts+1,lease_at=now()
 where f.id=(select q.id from public.gencouv_atlas_followups q join public.gencouv_atlas_subscribers s on s.chat_id=q.chat_id
   where q.state='pending' and q.due_at<=now() and q.next_attempt_at<=now()
     and s.consent and s.consent_update_id=q.consent_version and s.followup_preference='standard' and coalesce(s.preference_update_id,-1)=q.preference_version and s.stage<>'connected_reported' and s.telegram_blocked_at is null
     and (s.last_marketing_at is null or s.last_marketing_at<=now()-interval '24 hours')
     and not exists(select 1 from public.gencouv_atlas_followups other where other.chat_id=q.chat_id and other.state='sending')
   order by q.due_at,q.id for update of q skip locked limit 1)
 returning f.*;
$$;

-- This is the last database operation before a provider request. The row lock
-- serializes simultaneous follow-ups, and reserves the frequency window even
-- if the provider outcome becomes uncertain.
create function public.gencouv_atlas_authorize_followup(p_id bigint)
returns table(authorized boolean, stage text, interest text, first_name text, community_status text)
language plpgsql security invoker set search_path=public as $$
declare f public.gencouv_atlas_followups; s public.gencouv_atlas_subscribers;
begin
 select * into f from public.gencouv_atlas_followups where id=p_id and state='sending';
 if not found then return; end if;
 select * into s from public.gencouv_atlas_subscribers where chat_id=f.chat_id for update;
 if not found or not s.consent or s.consent_update_id is distinct from f.consent_version or s.followup_preference<>'standard' or coalesce(s.preference_update_id,-1)<>f.preference_version or s.stage='connected_reported' or s.telegram_blocked_at is not null
    or (s.last_marketing_at is not null and s.last_marketing_at>now()-interval '24 hours') then
   return query select false, null::text, null::text, null::text, null::text; return;
 end if;
 update public.gencouv_atlas_subscribers set last_marketing_at=now() where chat_id=f.chat_id;
 return query select true,s.stage,s.interest,s.first_name,s.community_status;
end; $$;
create function public.gencouv_atlas_reconcile_followups() returns integer language plpgsql security invoker set search_path=public as $$
declare changed integer;
begin
 update public.gencouv_atlas_followups f set state='skipped' where f.state='pending' and not exists(
  select 1 from public.gencouv_atlas_subscribers s where s.chat_id=f.chat_id and s.consent and s.consent_update_id=f.consent_version
   and s.followup_preference='standard' and coalesce(s.preference_update_id,-1)=f.preference_version and s.stage<>'connected_reported' and s.telegram_blocked_at is null);
 get diagnostics changed=row_count;return changed;
end; $$;
revoke all on function public.gencouv_atlas_schedule_followups() from public,anon,authenticated;
revoke all on function public.gencouv_atlas_claim_followup() from public,anon,authenticated;
revoke all on function public.gencouv_atlas_authorize_followup(bigint) from public,anon,authenticated;
revoke all on function public.gencouv_atlas_reconcile_followups() from public,anon,authenticated;
grant execute on function public.gencouv_atlas_schedule_followups() to service_role;
grant execute on function public.gencouv_atlas_claim_followup() to service_role;
grant execute on function public.gencouv_atlas_authorize_followup(bigint) to service_role;
grant execute on function public.gencouv_atlas_reconcile_followups() to service_role;
