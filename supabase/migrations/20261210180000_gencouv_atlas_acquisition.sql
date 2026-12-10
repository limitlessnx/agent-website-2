create table if not exists public.gencouv_atlas_subscribers (
  chat_id bigint primary key,
  first_name text not null default '',
  source text,
  consent boolean not null default false,
  consent_updated_at timestamptz,
  interest text check (interest in ('nexus','ironclad')),
  last_update_id bigint not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
alter table public.gencouv_atlas_subscribers enable row level security;
revoke all on public.gencouv_atlas_subscribers from anon, authenticated;
grant select, insert, update on public.gencouv_atlas_subscribers to service_role;
create or replace function public.gencouv_atlas_capture(p_chat_id bigint,p_name text,p_source text,p_update_id bigint,p_consent boolean,p_interest text)
returns boolean language plpgsql security invoker set search_path=public as $$
declare changed integer;
begin
 insert into public.gencouv_atlas_subscribers(chat_id,first_name,source,last_update_id,consent,consent_updated_at,interest)
 values(p_chat_id,p_name,p_source,p_update_id,coalesce(p_consent,false),case when p_consent is not null then now() end,p_interest)
 on conflict(chat_id) do update set first_name=excluded.first_name,source=coalesce(gencouv_atlas_subscribers.source,excluded.source),
 last_update_id=excluded.last_update_id,last_seen_at=now(),consent=coalesce(p_consent,gencouv_atlas_subscribers.consent),
 consent_updated_at=case when p_consent is not null then now() else gencouv_atlas_subscribers.consent_updated_at end,
 interest=coalesce(p_interest,gencouv_atlas_subscribers.interest)
 where gencouv_atlas_subscribers.last_update_id < excluded.last_update_id;
 get diagnostics changed = row_count;
 return changed = 1;
end; $$;
revoke all on function public.gencouv_atlas_capture(bigint,text,text,bigint,boolean,text) from public, anon, authenticated;
grant execute on function public.gencouv_atlas_capture(bigint,text,text,bigint,boolean,text) to service_role;
