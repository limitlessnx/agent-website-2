-- Staging proposal; apply after control-plane-proposal.sql. No production dispatch by default.
begin;
alter table public.flux_studio_workspaces add column worker_enabled boolean not null default false;
create table public.flux_studio_worker_runs (
 organization_id uuid not null,
 production_id uuid not null,
 lease_id uuid not null default gen_random_uuid(),
 expires_at timestamptz not null,
 status text not null check(status in ('active','expired','failed','submitted')),
 progress integer not null default 0 check(progress between 0 and 100),
 receipt jsonb,
 updated_at timestamptz not null default now(),
 primary key(organization_id,production_id),
 foreign key(organization_id,production_id) references public.flux_studio_productions(organization_id,id)
);
create unique index flux_studio_one_worker_run on public.flux_studio_worker_runs(organization_id) where status='active';
alter table public.flux_studio_worker_runs enable row level security;
revoke all on public.flux_studio_worker_runs from public,anon,authenticated,service_role;
grant select,insert,update on public.flux_studio_worker_runs to service_role;

create function public.flux_studio_worker_claim(p_org uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare job public.flux_studio_productions%rowtype; run public.flux_studio_worker_runs%rowtype; package jsonb; destination text;
begin
 select w.drive_folder_id into destination from public.flux_studio_workspaces w join public.organizations o on o.id=w.organization_id
 where w.organization_id=p_org and w.enabled and w.worker_enabled and o.status='active' for update of w;
 if not found or destination is null then return jsonb_build_object('status','disabled'); end if;
 -- Expired work is held, never automatically dispatched a second time.
 with stale as (update public.flux_studio_worker_runs set status='expired',updated_at=now() where organization_id=p_org and status='active' and expires_at<=now() returning production_id)
 update public.flux_studio_productions p set status='held' from stale where p.organization_id=p_org and p.id=stale.production_id and p.status='rendering';
 if exists(select 1 from public.flux_studio_worker_runs where organization_id=p_org and status='active') then return jsonb_build_object('status','busy'); end if;
 select * into job from public.flux_studio_productions p where p.organization_id=p_org and p.status='queued' and not exists(select 1 from public.flux_studio_worker_runs r where r.organization_id=p_org and r.production_id=p.id) order by p.release_date,p.id limit 1 for update;
 if not found then return jsonb_build_object('status','idle'); end if;
 select item into package from public.flux_studio_weeks w cross join lateral jsonb_array_elements(w.manifest->'videos') item where w.organization_id=p_org and item->>'video_id'=job.external_id;
 if package is null then raise exception 'Missing production manifest'; end if;
 insert into public.flux_studio_worker_runs(organization_id,production_id,expires_at,status) values(p_org,job.id,now()+interval '15 minutes','active') returning * into run;
 update public.flux_studio_productions set status='rendering' where organization_id=p_org and id=job.id;
 return jsonb_build_object('status','claimed','production_id',job.id,'lease_id',run.lease_id,'expires_at',run.expires_at,'package',package,'drive_folder_id',destination,'publish',false);
end $$;

create function public.flux_studio_worker_report(p_org uuid,p_production uuid,p_lease uuid,p_action text,p_progress integer,p_receipt jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare run public.flux_studio_worker_runs%rowtype; duration integer; asset jsonb; destination text;
begin
 select w.drive_folder_id into destination from public.flux_studio_workspaces w join public.organizations o on o.id=w.organization_id
 where w.organization_id=p_org and w.enabled and w.worker_enabled and o.status='active' for update of w;
 if not found or destination is null then raise exception 'Worker disabled' using errcode='42501'; end if;
 select * into run from public.flux_studio_worker_runs where organization_id=p_org and production_id=p_production and lease_id=p_lease for update;
 if not found then raise exception 'Invalid lease'; end if;
 -- Exact repeat of a submitted receipt is safe after a lost HTTP response.
 if p_action='submit' and run.status='submitted' and run.receipt=p_receipt then return jsonb_build_object('status','review','verification','pending'); end if;
 if run.status<>'active' or run.expires_at<=now() then raise exception 'Inactive or expired lease'; end if;
 select duration_seconds into duration from public.flux_studio_productions where organization_id=p_org and id=p_production and status='rendering' for update;
 if not found then raise exception 'Production not rendering'; end if;
 if p_action='heartbeat' then
  if p_progress is null or p_progress<run.progress or p_progress>99 then raise exception 'Invalid progress'; end if;
  update public.flux_studio_worker_runs set progress=p_progress,expires_at=now()+interval '15 minutes',updated_at=now() where organization_id=p_org and production_id=p_production;
  return jsonb_build_object('status','rendering','progress',p_progress);
 elsif p_action='fail' then
  update public.flux_studio_worker_runs set status='failed',updated_at=now() where organization_id=p_org and production_id=p_production;
  update public.flux_studio_productions set status='held' where organization_id=p_org and id=p_production;
  return jsonb_build_object('status','held');
 elsif p_action='submit' then
  if p_receipt is null or octet_length(p_receipt::text)>65536 or (p_receipt->>'folder_id') is distinct from destination or (p_receipt->>'seconds')::integer is distinct from duration or (p_receipt->'publish') is distinct from 'false'::jsonb or (p_receipt->'technical_pass') is distinct from 'true'::jsonb or jsonb_typeof(p_receipt->'assets') is distinct from 'array' then raise exception 'Invalid receipt'; end if;
  if jsonb_array_length(p_receipt->'assets')<>8 then raise exception 'Complete package required'; end if;
  for asset in select value from jsonb_array_elements(p_receipt->'assets') loop
   if coalesce(asset->>'kind','') not in ('audio','master','thumbnail','background','motion','video','metadata','quality') or coalesce(asset->>'drive_file_id','') !~ '^[A-Za-z0-9_-]{1,200}$' or coalesce(asset->>'sha256','') !~ '^[0-9a-f]{64}$' or coalesce((asset->>'size_bytes')::bigint,0)<=0 then raise exception 'Invalid asset'; end if;
  end loop;
  if (select count(distinct value->>'kind') from jsonb_array_elements(p_receipt->'assets'))<>8 or (select count(distinct value->>'drive_file_id') from jsonb_array_elements(p_receipt->'assets'))<>8 then raise exception 'Duplicate assets'; end if;
  -- Worker claims are NOT independent proof. Do not populate the trusted asset registry.
  update public.flux_studio_worker_runs set status='submitted',progress=100,receipt=p_receipt,updated_at=now() where organization_id=p_org and production_id=p_production;
  update public.flux_studio_productions set status='review' where organization_id=p_org and id=p_production;
  return jsonb_build_object('status','review','verification','pending');
 else raise exception 'Unknown action'; end if;
end $$;
revoke all on function public.flux_studio_worker_claim(uuid),public.flux_studio_worker_report(uuid,uuid,uuid,text,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.flux_studio_worker_claim(uuid),public.flux_studio_worker_report(uuid,uuid,uuid,text,integer,jsonb) to service_role;
commit;
