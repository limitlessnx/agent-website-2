alter table public.gencouv_atlas_subscribers add column if not exists stage text not null default 'new';
create table if not exists public.gencouv_atlas_outbox (
 update_id bigint primary key,
 chat_id bigint not null references public.gencouv_atlas_subscribers(chat_id),
 payload jsonb not null,
 state text not null default 'pending' check(state in ('pending','sending','sent','failed','uncertain')),
 attempts integer not null default 0,
 next_attempt_at timestamptz not null default now(),
 lease_at timestamptz,
 sent_at timestamptz
);
alter table public.gencouv_atlas_outbox enable row level security;
revoke all on public.gencouv_atlas_outbox from public, anon, authenticated;
grant select,insert,update on public.gencouv_atlas_outbox to service_role;
create index if not exists gencouv_atlas_outbox_pending on public.gencouv_atlas_outbox(next_attempt_at) where state='pending';
create or replace function public.gencouv_atlas_enqueue(p_chat_id bigint,p_name text,p_source text,p_update_id bigint,p_consent boolean,p_interest text,p_stage text,p_payload jsonb)
returns boolean language plpgsql security invoker set search_path=public as $$
begin
 if not public.gencouv_atlas_capture(p_chat_id,p_name,p_source,p_update_id,p_consent,p_interest) then return false; end if;
 update public.gencouv_atlas_subscribers set stage=coalesce(p_stage,stage) where chat_id=p_chat_id;
 insert into public.gencouv_atlas_outbox(update_id,chat_id,payload) values(p_update_id,p_chat_id,p_payload) on conflict do nothing;
 return true;
end; $$;
create or replace function public.gencouv_atlas_claim(p_update_id bigint default null)
returns setof public.gencouv_atlas_outbox language sql security invoker set search_path=public as $$
 update public.gencouv_atlas_outbox o set state='sending',attempts=attempts+1,lease_at=now()
 where o.update_id=(select q.update_id from public.gencouv_atlas_outbox q where q.state='pending' and q.next_attempt_at<=now() and (p_update_id is null or q.update_id=p_update_id) order by q.next_attempt_at,q.update_id for update skip locked limit 1)
 returning o.*;
$$;
revoke all on function public.gencouv_atlas_enqueue(bigint,text,text,bigint,boolean,text,text,jsonb) from public, anon, authenticated;
revoke all on function public.gencouv_atlas_claim(bigint) from public, anon, authenticated;
grant execute on function public.gencouv_atlas_enqueue(bigint,text,text,bigint,boolean,text,text,jsonb) to service_role;
grant execute on function public.gencouv_atlas_claim(bigint) to service_role;
