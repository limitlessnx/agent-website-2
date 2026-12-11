-- Recorded expenditure is reporting data only; it never purchases advertising.
create table public.gencouv_atlas_campaign_spend (
 source text primary key check(source ~ '^[A-Za-z0-9_-]{1,64}$'),
 amount_usd numeric(14,2) not null check(amount_usd>=0),
 updated_at timestamptz not null default now()
);
alter table public.gencouv_atlas_campaign_spend enable row level security;
revoke all on public.gencouv_atlas_campaign_spend from public,anon,authenticated;
grant select,insert,update on public.gencouv_atlas_campaign_spend to service_role;

create function public.gencouv_atlas_campaign_metrics()
returns table(source text,starts bigint,opted_in bigint,confirmed_joins bigint,explored bigint,onboarding_requested bigint,funding_reported bigint,amount_usd numeric)
language sql security invoker set search_path=public as $$
 with sources as (select distinct s.source from public.gencouv_atlas_subscribers s where s.source is not null union select c.source from public.gencouv_atlas_campaign_spend c)
 select x.source,count(s.chat_id),count(s.chat_id) filter(where s.consent),count(s.chat_id) filter(where s.community_joined_at is not null),
 count(s.chat_id) filter(where s.interest is not null or exists(select 1 from public.gencouv_atlas_interactions i where i.chat_id=s.chat_id and i.action in ('strategies','nexus','ironclad'))),
 count(s.chat_id) filter(where exists(select 1 from public.gencouv_atlas_admin_notifications n where n.chat_id=s.chat_id and n.event_kind='onboarding_started')),
 count(s.chat_id) filter(where exists(select 1 from public.gencouv_atlas_admin_notifications n where n.chat_id=s.chat_id and n.event_kind='funded_reported')),
 c.amount_usd
 from sources x left join public.gencouv_atlas_subscribers s on s.source=x.source left join public.gencouv_atlas_campaign_spend c on c.source=x.source
 group by x.source,c.amount_usd order by count(s.chat_id) desc,x.source;
$$;
revoke all on function public.gencouv_atlas_campaign_metrics() from public,anon,authenticated;
grant execute on function public.gencouv_atlas_campaign_metrics() to service_role;
