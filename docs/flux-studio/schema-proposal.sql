-- Review-only schema proposal: generate a migration with the Supabase CLI after staging validation.
begin;
create table public.flux_studio_workspaces (
 organization_id uuid primary key references public.organizations(id),
 channel_name text not null check (length(channel_name) between 1 and 160),
 enabled boolean not null default false,
 drive_folder_id text check (drive_folder_id is null or drive_folder_id ~ '^[A-Za-z0-9_-]{1,200}$'),
 created_at timestamptz not null default now()
);
create table public.flux_studio_productions (
 organization_id uuid not null references public.flux_studio_workspaces(organization_id),
 id uuid not null default gen_random_uuid(),
 external_id text not null check(length(external_id) between 1 and 160),
 title text not null check(length(title) between 1 and 200),
 series text not null check(series in ('3AM','LOCKED IN','CEO MODE','FLOW STATE','DEADLINE MODE','MIDNIGHT BUILDER')),
 release_date date not null,
 duration_seconds integer not null check(duration_seconds in (1800,3600,5400,7200,10800)),
 status text not null default 'planned' check(status in ('planned','queued','rendering','review','approved','held')),
 created_at timestamptz not null default now(),
 primary key(organization_id,id), unique(organization_id,external_id)
);
create index flux_studio_productions_calendar on public.flux_studio_productions(organization_id,release_date,id);
create table public.flux_studio_assets (
 organization_id uuid not null,
 production_id uuid not null,
 id uuid not null default gen_random_uuid(),
 kind text not null check(kind in ('audio','master','thumbnail','background','motion','video','metadata','quality')),
 attempt integer not null check(attempt between 1 and 3),
 drive_file_id text not null check(drive_file_id ~ '^[A-Za-z0-9_-]{1,200}$'),
 sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),
 size_bytes bigint not null check(size_bytes > 0),
 created_at timestamptz not null default now(),
 primary key(organization_id,id),
 foreign key(organization_id,production_id) references public.flux_studio_productions(organization_id,id),
 unique(organization_id,production_id,kind,attempt)
);
alter table public.flux_studio_workspaces enable row level security;
alter table public.flux_studio_productions enable row level security;
alter table public.flux_studio_assets enable row level security;
revoke all on public.flux_studio_workspaces,public.flux_studio_productions,public.flux_studio_assets from public,anon,authenticated,service_role;
grant select,insert,update on public.flux_studio_workspaces,public.flux_studio_productions,public.flux_studio_assets to service_role;
-- No browser grants or policies. Access is mediated by existing server-side session and live owner membership checks.
commit;
