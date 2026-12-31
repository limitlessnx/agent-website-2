create or replace function public.gencouv_support_bot_apply_update(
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
  v_accepted boolean := false;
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
    v_accepted := true;
  elsif p_action = 'next' and v_state.status = 'active'
        and p_expected_step = v_state.current_step and v_state.current_step < 7 then
    update public.gencouv_support_bot_onboarding
      set current_step = current_step + 1,
          last_activity_at = now(),
          activity_version = activity_version + 1,
          updated_at = now()
      where gencouv_support_bot_onboarding.chat_id = p_chat_id;
    v_accepted := true;
  elsif p_action = 'current' and v_state.status = 'active'
        and (p_expected_step is null or p_expected_step = v_state.current_step) then
    update public.gencouv_support_bot_onboarding
      set last_activity_at = now(),
          activity_version = activity_version + 1,
          updated_at = now()
      where gencouv_support_bot_onboarding.chat_id = p_chat_id;
    v_accepted := true;
  elsif p_action = 'activity' and v_state.status = 'active' then
    update public.gencouv_support_bot_onboarding
      set last_activity_at = now(),
          activity_version = activity_version + 1,
          updated_at = now()
      where gencouv_support_bot_onboarding.chat_id = p_chat_id;
    v_accepted := true;
  elsif p_action = 'complete' and v_state.status = 'active'
        and v_state.current_step = 7 and p_expected_step = 7 then
    update public.gencouv_support_bot_onboarding
      set status = 'completed',
          completed_at = now(),
          last_activity_at = now(),
          activity_version = activity_version + 1,
          updated_at = now()
      where gencouv_support_bot_onboarding.chat_id = p_chat_id;
    v_accepted := true;
  elsif p_action = 'stop' then
    update public.gencouv_support_bot_onboarding
      set reminders_opted_out = true,
          last_activity_at = now(),
          activity_version = activity_version + 1,
          updated_at = now()
      where gencouv_support_bot_onboarding.chat_id = p_chat_id;
    v_accepted := true;
  elsif p_action = 'resume' and v_state.status = 'active' then
    update public.gencouv_support_bot_onboarding
      set reminders_opted_out = false,
          last_activity_at = now(),
          activity_version = activity_version + 1,
          updated_at = now()
      where gencouv_support_bot_onboarding.chat_id = p_chat_id;
    v_accepted := true;
  end if;

  select * into v_state
    from public.gencouv_support_bot_onboarding
    where gencouv_support_bot_onboarding.chat_id = p_chat_id;

  return query select v_state.chat_id, v_state.current_step, v_state.status,
    v_state.activity_version, v_state.reminders_opted_out, v_accepted;
end;
$$;
