\set ON_ERROR_STOP on
begin;
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,allowed_mime_types text[],file_size_limit bigint);
create table storage.objects(id uuid primary key,bucket_id text);
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant select,insert on storage.objects to authenticated;
create policy synthetic_broad_read on storage.objects for select to authenticated using(true);
create policy synthetic_broad_insert on storage.objects for insert to authenticated with check(true);
create table public.organizations(id uuid primary key,status text not null);
create table public.flux_studio_workspaces(organization_id uuid primary key references public.organizations(id),enabled boolean not null);
create table public.flux_studio_productions(
  organization_id uuid not null references public.flux_studio_workspaces(organization_id),
  id uuid not null,
  release_date date not null,
  duration_seconds integer not null,
  status text not null,
  primary key(organization_id,id)
);
grant select on organizations,flux_studio_workspaces,flux_studio_productions to service_role;
create table public.flux_studio_assets(
  organization_id uuid not null, production_id uuid not null, attempt integer not null,
  kind text not null, sha256 text not null, size_bytes bigint not null
);
grant select,insert,update on public.flux_studio_assets to service_role;


\ir ../../supabase/migrations/20261204033000_flux_studio_youtube_delivery.sql
\ir ../../supabase/migrations/20261205120000_flux_studio_daily_release_dispatch.sql

insert into organizations values('00000000-0000-0000-0000-000000000001','active');
insert into flux_studio_workspaces values('00000000-0000-0000-0000-000000000001',true);
insert into flux_studio_productions values('00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000002',(statement_timestamp() at time zone 'Africa/Lagos')::date,5400,'approved');
insert into flux_studio_youtube_jobs(organization_id,production_id,channel_id,plan_week,
  media_duration_seconds,quality_sha256,rights_verified,technical_pass,sha256,storage_etag,
  size_bytes,not_before,visibility,title,state)
values(
  '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
  'UCaaaaaaaaaaaaaaaaaaaaaa',date_trunc('week',statement_timestamp() at time zone 'Africa/Lagos')::date,
  1800,repeat('d',64),true,true,repeat('e',64),repeat('f',32),5000,
  date_trunc('day',statement_timestamp() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos',
  'public','Synthetic QA only','queued');

do $$
begin
  if has_function_privilege('authenticated','public.claim_flux_studio_youtube_job(uuid,text,uuid,boolean,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.claim_flux_studio_daily_release(uuid,text,uuid,date)','EXECUTE')
    or has_table_privilege('authenticated','public.flux_studio_youtube_jobs','SELECT') then raise exception 'browser privilege leak'; end if;
end $$;
insert into storage.objects values ('00000000-0000-0000-0000-000000000021','flux-studio-video-queue'),('00000000-0000-0000-0000-000000000022','unrelated');
set local role authenticated;
do $bucket$
begin
  if (select count(*) from storage.objects) <> 1 or exists(select 1 from storage.objects where bucket_id='flux-studio-video-queue') then
    raise exception 'private bucket visible to browser role'; end if;
  begin
    insert into storage.objects values('00000000-0000-0000-0000-000000000023','flux-studio-video-queue');
    raise exception 'browser insert permitted';
  exception when insufficient_privilege then null;
  end;
end $bucket$;
reset role;
set local role service_role;
do $$
declare
  org uuid='00000000-0000-0000-0000-000000000001';
  lease uuid='00000000-0000-0000-0000-000000000010';
  channel text='UCaaaaaaaaaaaaaaaaaaaaaa';
  ws date=date_trunc('week',statement_timestamp() at time zone 'Africa/Lagos')::date;
begin
  if exists(select 1 from public.claim_flux_studio_youtube_job(org,channel,lease,true)) then raise exception 'wrong duration claimed'; end if;
  update public.flux_studio_youtube_jobs set media_duration_seconds=5400;
  if exists(select 1 from public.claim_flux_studio_youtube_job(org,channel,lease,true)) then raise exception 'no public approval but claimed'; end if;
  insert into public.flux_studio_youtube_public_approvals(organization_id,channel_id,week_start,approval_reference,active)
    values(org,channel,ws-7,'synthetic prior week',true);
  if exists(select 1 from public.claim_flux_studio_youtube_job(org,channel,lease,true)) then raise exception 'stale public approval used'; end if;
  insert into public.flux_studio_youtube_public_approvals(organization_id,channel_id,week_start,approval_reference,active)
    values(org,channel,ws,'synthetic current week',true);
  if exists(select 1 from public.claim_flux_studio_youtube_job(org,channel,lease,false)) then raise exception 'global public gate ignored'; end if;
  if exists(select 1 from public.claim_flux_studio_youtube_job(org,channel,lease,true,'00000000-0000-0000-0000-000000000044'))
    then raise exception 'pinned continuation claimed a different job'; end if;
  if not exists(select 1 from public.claim_flux_studio_youtube_job(org,channel,lease,true) j where j.lease_id=lease and j.state='uploading') then raise exception 'expected approved job was not claimed'; end if;
  if exists(select 1 from public.claim_flux_studio_youtube_job(org,channel,'00000000-0000-0000-0000-000000000011',true)) then raise exception 'double claim'; end if;
  update public.flux_studio_youtube_jobs set session_ciphertext='synthetic',lease_id=null,lease_until=null;
  if not exists(select 1 from public.claim_flux_studio_youtube_job(org,channel,lease,true,(select id from public.flux_studio_youtube_jobs))
    j where j.session_ciphertext='synthetic' and j.lease_id=lease) then raise exception 'same-session continuation not claimed'; end if;
end $$;
do $planned$
declare
  org uuid='00000000-0000-0000-0000-000000000001';
  prod uuid='00000000-0000-0000-0000-000000000002';
  lease uuid='00000000-0000-0000-0000-000000000010';
  channel text='UCaaaaaaaaaaaaaaaaaaaaaa';
  today date=(statement_timestamp() at time zone 'Africa/Lagos')::date;
  at timestamptz=statement_timestamp()+interval '25 minutes';
begin
  update public.flux_studio_youtube_jobs set state='queued',lease_id=null,lease_until=null,session_ciphertext=null;
  if exists(select 1 from public.claim_flux_studio_daily_release(org,channel,lease,today)) then raise exception 'unscheduled public job claimed'; end if;
  if (at at time zone 'Africa/Lagos')::date<>today then return; end if;
  update public.flux_studio_youtube_jobs set publish_at=at;
  if exists(select 1 from public.claim_flux_studio_daily_release(org,channel,lease,today)) then raise exception 'unarchived public job claimed'; end if;
  insert into public.flux_studio_assets values(org,prod,1,'video',repeat('e',64),5000),(org,prod,2,'quality',repeat('d',64),300);
  if exists(select 1 from public.claim_flux_studio_daily_release(org,channel,lease,today)) then raise exception 'mismatched archive attempt used'; end if;
  update public.flux_studio_assets set attempt=1 where kind='quality';
  if exists(select 1 from public.claim_flux_studio_daily_release(org,channel,lease,today+1)) then raise exception 'date before activation claimed'; end if;
  if not exists(select 1 from public.claim_flux_studio_daily_release(org,channel,lease,today) j where j.state='uploading' and j.lease_id=lease) then raise exception 'eligible calendar job not claimed'; end if;
  if exists(select 1 from public.claim_flux_studio_daily_release(org,channel,lease,today)) then raise exception 'daily job double-claimed'; end if;
end $planned$;
reset role;
rollback;

