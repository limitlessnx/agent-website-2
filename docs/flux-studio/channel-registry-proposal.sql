-- Review-only, additive foundation. No migration applied or legacy data moved.
-- Generate a dated migration with Supabase CLI after fixture validation.
begin;
create table public.flux_studio_channel_drafts (
 organization_id uuid not null references public.flux_studio_workspaces(organization_id),
 id uuid not null default gen_random_uuid(),
 name text not null check(char_length(btrim(name)) between 1 and 120),
 handle text not null check(handle=lower(handle) and handle ~ '^@[a-z0-9._-]{3,30}$' and handle<>'@limitlessmindhaven'),
 creative_brief text not null check(char_length(btrim(creative_brief)) between 10 and 2000),
 weekly_target integer not null check(weekly_target between 1 and 7),
 target_duration_minutes integer not null check(target_duration_minutes between 1 and 720),
 monthly_budget_cents integer check(monthly_budget_cents between 0 and 10000000),
 created_by uuid not null,
 created_at timestamptz not null default now(),
 primary key(organization_id,id),
 unique(organization_id,handle)
);
alter table public.flux_studio_channel_drafts enable row level security;
revoke all on public.flux_studio_channel_drafts from public,anon,authenticated,service_role;
grant select,insert on public.flux_studio_channel_drafts to service_role;
commit;
