create table public.gencouv_support_bot_onboarding (
  chat_id bigint primary key,
  current_step smallint not null default 1 check (current_step between 1 and 7),
  status text not null default 'active' check (status in ('active', 'completed')),
  activity_version bigint not null default 1,
  last_activity_at timestamptz not null default now(),
  completed_at timestamptz,
  reminders_opted_out boolean not null default false,
  telegram_blocked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'active' and completed_at is null) or (status = 'completed' and completed_at is not null))
);

create table public.gencouv_support_bot_followups (
  id bigint generated always as identity primary key,
  chat_id bigint not null references public.gencouv_support_bot_onboarding(chat_id) on delete cascade,
  activity_version bigint not null,
  kind text not null check (kind in ('24h', '72h')),
  due_at timestamptz not null,
  state text not null default 'pending' check (state in ('pending', 'sending', 'sent', 'failed', 'uncertain', 'skipped')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_at timestamptz,
  sent_at timestamptz,
  unique (chat_id, activity_version, kind)
);

alter table public.gencouv_support_bot_onboarding enable row level security;
alter table public.gencouv_support_bot_followups enable row level security;
revoke all on public.gencouv_support_bot_onboarding from public, anon, authenticated;
revoke all on public.gencouv_support_bot_followups from public, anon, authenticated;
grant select, insert, update on public.gencouv_support_bot_onboarding to service_role;
grant select, insert, update on public.gencouv_support_bot_followups to service_role;
grant usage, select on sequence public.gencouv_support_bot_followups_id_seq to service_role;
create index gencouv_support_bot_followups_due on public.gencouv_support_bot_followups(due_at, next_attempt_at) where state = 'pending';
create index gencouv_support_bot_onboarding_active on public.gencouv_support_bot_onboarding(last_activity_at) where status = 'active';

create function public.gencouv_support_bot_apply_update(
  p_chat_id bigint,
  p_action text,
  p_expected_step smallint default null
)
returns table (
  chat_id bigint,
  current_step smallint,
  status text,
  activity_version bigint,
  reminders_opted_out boolean,
  accepted boolean
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_state public.gencouv_support_bot_onboarding%rowtype;
begin
  if p_action not in ('start', 'next', 'current', 'activity', 'complete', 'stop', 'resume') then
    raise exception 'Unsupported support-bot onboarding action';
  end if;

  select * into v_state
    from public.gencouv_support_bot_onboarding
    where gencouv_support_bot_onboarding.chat_id = p_chat_id
    for update;

  if not found and p_action = 'start' then
    insert into public.gencouv_support_bot_onboarding(chat_id)
      values (p_chat_id)
      on conflict (chat_id) do nothing;
    select * into v_state
      from public.gencouv_support_bot_onboarding
      where gencouv_support_bot_onboarding.chat_id = p_chat_id
      for update;
  end if;

  if not found then
    return query select p_chat_id, null::smallint, null::text, 0::bigint, false, false;
    return;
  end if;

  if p_action = 'start' then
    if v_state.status = 'completed' then
      update public.gencouv_support_bot_onboarding
        set current_step = 1,
            status = 'active',
            completed_at = null,
            last_activity_at = now(),
            activity_version = activity_version + 1,
            updated_at = now()
        where gencouv_support_bot_onboarding.chat_id = p_chat_id;
    else
      update public.gencouv_support_bot_onboarding
        set last_activity_at = now(),
            activity_version = activity_version + 1,
            updated_at = now()
        where gencouv_support_bot_onboarding.chat_id = p_chat_id;
    end if;
  elsif p_action = 'next' and v_state.status = 'active'
        and p_expected_step = v_state.current_step and v_state.current_step < 7 then
    update public.gencouv_support_bot_onboarding
      set current_step = current_step + 1,
          last_activity_at = now(),
          activity_version = activity_version + 1,
          updated_at = now()
      where gencouv_support_bot_onboarding.chat_id = p_chat_id;
  elsif p_action = 'current' and v_state.status = 'active'
        and (p_expected_step is null or p_expected_step = v_state.current_step) then
    update public.gencouv_support_bot_onboarding
      set last_activity_at = now(),
          activity_version = activity_version + 1,
          updated_at = now()
      where gencouv_support_bot_onboarding.chat_id = p_chat_id;
  elsif p_action = 'activity' and v_state.status = 'active' then
    update public.gencouv_support_bot_onboarding
      set last_activity_at = now(),
          activity_version = activity_version + 1,
          updated_at = now()
      where gencouv_support_bot_onboarding.chat_id = p_chat_id;
  elsif p_action = 'complete' and v_state.status = 'active'
        and v_state.current_step = 7 and p_expected_step = 7 then
    update public.gencouv_support_bot_onboarding
      set status = 'completed',
          completed_at = now(),
          last_activity_at = now(),
          activity_version = activity_version + 1,
          updated_at = now()
      where gencouv_support_bot_onboarding.chat_id = p_chat_id;
  elsif p_action = 'stop' then
    update public.gencouv_support_bot_onboarding
      set reminders_opted_out = true,
          last_activity_at = now(),
          activity_version = activity_version + 1,
          updated_at = now()
      where gencouv_support_bot_onboarding.chat_id = p_chat_id;
  elsif p_action = 'resume' and v_state.status = 'active' then
    update public.gencouv_support_bot_onboarding
      set reminders_opted_out = false,
          last_activity_at = now(),
          activity_version = activity_version + 1,
          updated_at = now()
      where gencouv_support_bot_onboarding.chat_id = p_chat_id;
  end if;

  select * into v_state
    from public.gencouv_support_bot_onboarding
    where gencouv_support_bot_onboarding.chat_id = p_chat_id;

  return query select v_state.chat_id, v_state.current_step, v_state.status,
    v_state.activity_version, v_state.reminders_opted_out, true;
end;
$$;

create function public.gencouv_support_bot_schedule_followups()
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  inserted integer;
begin
  insert into public.gencouv_support_bot_followups(chat_id, activity_version, kind, due_at)
  select o.chat_id, o.activity_version, v.kind, o.last_activity_at + v.delay
    from public.gencouv_support_bot_onboarding o
    cross join (values ('24h', interval '24 hours'), ('72h', interval '72 hours')) as v(kind, delay)
    where o.status = 'active'
      and not o.reminders_opted_out
      and o.telegram_blocked_at is null
  on conflict (chat_id, activity_version, kind) do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

create function public.gencouv_support_bot_claim_followup()
returns setof public.gencouv_support_bot_followups
language sql
security invoker
set search_path = public
as $$
  update public.gencouv_support_bot_followups f
    set state = 'sending', attempts = f.attempts + 1, lease_at = now()
    where f.id = (
      select candidate.id
        from public.gencouv_support_bot_followups candidate
        join public.gencouv_support_bot_onboarding o on o.chat_id = candidate.chat_id
        where candidate.state = 'pending'
          and candidate.due_at <= now()
          and candidate.next_attempt_at <= now()
          and candidate.activity_version = o.activity_version
          and o.status = 'active'
          and not o.reminders_opted_out
          and o.telegram_blocked_at is null
          and not exists (
            select 1 from public.gencouv_support_bot_followups other
              where other.chat_id = candidate.chat_id and other.state = 'sending'
          )
        order by candidate.due_at, candidate.id
        for update of candidate skip locked
        limit 1
    )
    returning f.*;
$$;

create function public.gencouv_support_bot_authorize_followup(p_id bigint)
returns table (authorized boolean, chat_id bigint, current_step smallint, kind text)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_followup public.gencouv_support_bot_followups%rowtype;
  v_onboarding public.gencouv_support_bot_onboarding%rowtype;
begin
  select * into v_followup
    from public.gencouv_support_bot_followups
    where id = p_id and state = 'sending'
    for update;
  if not found then
    return query select false, null::bigint, null::smallint, null::text;
    return;
  end if;

  select * into v_onboarding
    from public.gencouv_support_bot_onboarding
    where gencouv_support_bot_onboarding.chat_id = v_followup.chat_id
    for update;
  if not found or v_onboarding.status <> 'active'
      or v_onboarding.reminders_opted_out
      or v_onboarding.telegram_blocked_at is not null
      or v_onboarding.activity_version <> v_followup.activity_version then
    update public.gencouv_support_bot_followups set state = 'skipped'
      where id = p_id and state = 'sending';
    return query select false, null::bigint, null::smallint, null::text;
    return;
  end if;

  return query select true, v_followup.chat_id, v_onboarding.current_step, v_followup.kind;
end;
$$;

create function public.gencouv_support_bot_reconcile_followups()
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  changed integer;
begin
  update public.gencouv_support_bot_followups f set state = 'skipped'
    where f.state = 'pending'
      and not exists (
        select 1 from public.gencouv_support_bot_onboarding o
          where o.chat_id = f.chat_id
            and o.activity_version = f.activity_version
            and o.status = 'active'
            and not o.reminders_opted_out
            and o.telegram_blocked_at is null
      );
  get diagnostics changed = row_count;
  return changed;
end;
$$;

revoke all on function public.gencouv_support_bot_apply_update(bigint, text, smallint) from public, anon, authenticated;
revoke all on function public.gencouv_support_bot_schedule_followups() from public, anon, authenticated;
revoke all on function public.gencouv_support_bot_claim_followup() from public, anon, authenticated;
revoke all on function public.gencouv_support_bot_authorize_followup(bigint) from public, anon, authenticated;
revoke all on function public.gencouv_support_bot_reconcile_followups() from public, anon, authenticated;
grant execute on function public.gencouv_support_bot_apply_update(bigint, text, smallint) to service_role;
grant execute on function public.gencouv_support_bot_schedule_followups() to service_role;
grant execute on function public.gencouv_support_bot_claim_followup() to service_role;
grant execute on function public.gencouv_support_bot_authorize_followup(bigint) to service_role;
grant execute on function public.gencouv_support_bot_reconcile_followups() to service_role;
