create table public.gencouv_atlas_guides (
 step text primary key check(step in ('register','account','funding','connect')),
 instruction text not null default '' check(length(instruction)<=500),
 media_url text,
 updated_at timestamptz not null default now()
);
alter table public.gencouv_atlas_guides enable row level security;
revoke all on public.gencouv_atlas_guides from public,anon,authenticated;
grant select,insert,update on public.gencouv_atlas_guides to service_role;
insert into public.gencouv_atlas_guides(step) values('register'),('account'),('funding'),('connect') on conflict do nothing;
