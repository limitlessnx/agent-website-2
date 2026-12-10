create table public.gencouv_atlas_ai_daily (
 day date primary key,
 calls integer not null default 0
);
create table public.gencouv_atlas_ai_requests (
 update_id bigint primary key,
 chat_id bigint not null references public.gencouv_atlas_subscribers(chat_id),
 day date not null,
 state text not null default 'reserved' check(state in ('reserved','completed','failed')),
 input_tokens integer,
 output_tokens integer,
 created_at timestamptz not null default now()
);
alter table public.gencouv_atlas_ai_daily enable row level security;
alter table public.gencouv_atlas_ai_requests enable row level security;
revoke all on public.gencouv_atlas_ai_daily,public.gencouv_atlas_ai_requests from public,anon,authenticated;
grant select,insert,update on public.gencouv_atlas_ai_daily,public.gencouv_atlas_ai_requests to service_role;
create index gencouv_atlas_ai_per_user_day on public.gencouv_atlas_ai_requests(chat_id,day);

create function public.gencouv_atlas_reserve_ai(p_update_id bigint,p_chat_id bigint,p_limit integer)
returns boolean language plpgsql security invoker set search_path=public as $$
declare today date := (now() at time zone 'UTC')::date; used integer;
begin
 if p_limit is null or p_limit<1 or p_limit>500 or not exists(select 1 from public.gencouv_atlas_subscribers where chat_id=p_chat_id) then return false; end if;
 insert into public.gencouv_atlas_ai_daily(day,calls) values(today,0) on conflict(day) do nothing;
 select calls into used from public.gencouv_atlas_ai_daily where day=today for update;
 if used>=p_limit or exists(select 1 from public.gencouv_atlas_ai_requests where update_id=p_update_id)
    or (select count(*) from public.gencouv_atlas_ai_requests where chat_id=p_chat_id and day=today)>=5 then return false; end if;
 insert into public.gencouv_atlas_ai_requests(update_id,chat_id,day) values(p_update_id,p_chat_id,today);
 update public.gencouv_atlas_ai_daily set calls=calls+1 where day=today;
 return true;
end; $$;
create function public.gencouv_atlas_finish_ai(p_update_id bigint,p_success boolean,p_input_tokens integer,p_output_tokens integer)
returns void language sql security invoker set search_path=public as $$
 update public.gencouv_atlas_ai_requests set state=case when p_success then 'completed' else 'failed' end,
 input_tokens=case when p_input_tokens between 0 and 1000000 then p_input_tokens end,
 output_tokens=case when p_output_tokens between 0 and 1000000 then p_output_tokens end
 where update_id=p_update_id and state='reserved';
$$;
create function public.gencouv_atlas_ai_usage_today() returns jsonb language sql security invoker set search_path=public as $$
 select jsonb_build_object('calls',count(*),'input_tokens',coalesce(sum(input_tokens),0),'output_tokens',coalesce(sum(output_tokens),0),'failed',count(*) filter(where state='failed'))
 from public.gencouv_atlas_ai_requests where day=(now() at time zone 'UTC')::date;
$$;
revoke all on function public.gencouv_atlas_reserve_ai(bigint,bigint,integer),public.gencouv_atlas_finish_ai(bigint,boolean,integer,integer),public.gencouv_atlas_ai_usage_today() from public,anon,authenticated;
grant execute on function public.gencouv_atlas_reserve_ai(bigint,bigint,integer),public.gencouv_atlas_finish_ai(bigint,boolean,integer,integer),public.gencouv_atlas_ai_usage_today() to service_role;
