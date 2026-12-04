-- Flux Studio's YouTube delivery layer. Existing render and QA remain authoritative.
create table public.flux_studio_youtube_public_approvals (
  organization_id uuid not null references public.flux_studio_workspaces(organization_id),
  channel_id text not null check (channel_id ~ '^UC[A-Za-z0-9_-]{22}$'),
  week_start date not null check (extract(isodow from week_start)=1),
  approval_reference text not null check (char_length(btrim(approval_reference)) between 1 and 200),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (organization_id,channel_id,week_start)
);
alter table public.flux_studio_youtube_public_approvals enable row level security;
revoke all on public.flux_studio_youtube_public_approvals from public,anon,authenticated,service_role;
grant select,insert,update on public.flux_studio_youtube_public_approvals to service_role;

create table public.flux_studio_youtube_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.flux_studio_workspaces(organization_id),
  production_id uuid not null,
  channel_id text not null check (channel_id ~ '^UC[A-Za-z0-9_-]{22}$'),
  plan_week date not null check (extract(isodow from plan_week)=1),
  media_duration_seconds integer not null check (media_duration_seconds between 1 and 43200),
  quality_sha256 text not null check (quality_sha256 ~ '^[0-9a-f]{64}$'),
  rights_verified boolean not null default false,
  technical_pass boolean not null default false,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  storage_etag text check (storage_etag ~ '^"?[a-fA-F0-9]{32}(-[0-9]{1,6})?"?$'),
  storage_parts jsonb,
  size_bytes bigint not null check (size_bytes between 1 and 1073741824),
  not_before timestamptz not null,
  visibility text not null default 'private' check (visibility in ('private','public')),
  publish_at timestamptz,
  title text not null check (char_length(btrim(title)) between 1 and 100 and title !~ '[<>]'),
  description text not null default '' check (octet_length(description) <= 5000 and description !~ '[<>]'),
  tags text[] not null default '{}' check (cardinality(tags)<=20),
  state text not null default 'draft' check (state in ('draft','queued','uploading','uploaded','held')),
  lease_id uuid,
  lease_until timestamptz,
  session_ciphertext text,
  youtube_video_id text check (youtube_video_id ~ '^[A-Za-z0-9_-]{11}$'),
  hold_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(organization_id,production_id) references public.flux_studio_productions(organization_id,id),
  unique(organization_id,production_id),
  unique(organization_id,sha256),
  unique(youtube_video_id),
  check (state='draft' or (rights_verified and technical_pass)),
  check (publish_at is null or (visibility='public' and publish_at>=not_before+interval '10 minutes')),
  check ((storage_etag is null) <> (storage_parts is null)),
  check (storage_parts is null or (jsonb_typeof(storage_parts) = 'array' and jsonb_array_length(storage_parts) between 1 and 26)),
  check ((lease_id is null)=(lease_until is null)),
  check ((state='uploaded')=(youtube_video_id is not null)),
  check (state<>'uploaded' or session_ciphertext is null)
);

alter table public.flux_studio_youtube_jobs enable row level security;
revoke all on public.flux_studio_youtube_jobs from public,anon,authenticated,service_role;
grant select,insert,update on public.flux_studio_youtube_jobs to service_role;
create unique index flux_studio_youtube_one_public_slot_per_lagos_date
  on public.flux_studio_youtube_jobs(organization_id,channel_id,((coalesce(publish_at,not_before) at time zone 'Africa/Lagos')::date))
  where visibility='public' and state<>'draft';
create index flux_studio_youtube_jobs_dispatch on public.flux_studio_youtube_jobs(organization_id,channel_id,not_before)
  where state in ('queued','uploading');

insert into storage.buckets (id,name,public,allowed_mime_types,file_size_limit)
  values ('flux-studio-video-queue','flux-studio-video-queue',false,array['video/mp4','application/octet-stream'],1073741824)
  on conflict (id) do nothing;

create policy flux_studio_video_queue_server_only on storage.objects
  as restrictive for all to anon,authenticated
  using (bucket_id <> 'flux-studio-video-queue')
  with check (bucket_id <> 'flux-studio-video-queue');

create function public.claim_flux_studio_youtube_job(p_org_id uuid,p_channel_id text,p_lease_id uuid,p_public_enabled boolean,p_job_id uuid default null)
returns setof public.flux_studio_youtube_jobs
language sql
set search_path = ''
as $$
  with candidate as (
    select j.id from public.flux_studio_youtube_jobs j
    join public.flux_studio_productions p
      on p.organization_id=j.organization_id and p.id=j.production_id
    join public.flux_studio_workspaces w on w.organization_id=p.organization_id
    join public.organizations o on o.id=w.organization_id
    where j.organization_id=p_org_id and j.channel_id=p_channel_id
      and (p_job_id is null or (j.id=p_job_id and j.state='uploading' and j.session_ciphertext is not null))
      and p.status='approved' and w.enabled and o.status='active'
      and j.rights_verified and j.technical_pass and j.media_duration_seconds=p.duration_seconds
      and p.release_date between j.plan_week and j.plan_week+6
      and (coalesce(j.publish_at,j.not_before) at time zone 'Africa/Lagos')::date = p.release_date
      and j.state in ('queued','uploading')
      and j.not_before <= statement_timestamp()
      and (j.visibility='private' or (p_public_enabled and exists (select 1 from public.flux_studio_youtube_public_approvals a
        where a.organization_id=j.organization_id and a.channel_id=j.channel_id and a.week_start=j.plan_week and a.active)))
      and (j.lease_until is null or j.lease_until <= statement_timestamp())
    order by (j.session_ciphertext is not null) desc,j.not_before,j.created_at
    limit 1 for update of j skip locked
  )
  update public.flux_studio_youtube_jobs j
    set state='uploading',lease_id=p_lease_id,
      lease_until=statement_timestamp()+interval '6 minutes',updated_at=statement_timestamp()
    from candidate where j.id=candidate.id returning j.*;
$$;
revoke all on function public.claim_flux_studio_youtube_job(uuid,text,uuid,boolean,uuid) from public,anon,authenticated,service_role;
grant execute on function public.claim_flux_studio_youtube_job(uuid,text,uuid,boolean,uuid) to service_role;
