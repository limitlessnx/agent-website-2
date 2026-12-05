-- Separate claim for the daily release plan. Does not alter the manual or continuation path.
create function public.claim_flux_studio_daily_release(p_org_id uuid,p_channel_id text,p_lease_id uuid,p_start_date date)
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
      and p.status='approved' and w.enabled and o.status='active'
      and j.rights_verified and j.technical_pass and j.media_duration_seconds=p.duration_seconds
      and p.release_date between j.plan_week and j.plan_week+6
      and (coalesce(j.publish_at,j.not_before) at time zone 'Africa/Lagos')::date = p.release_date
      and p.release_date >= p_start_date
      and p.release_date = (statement_timestamp() at time zone 'Africa/Lagos')::date
      and j.visibility='public' and j.publish_at >= statement_timestamp()+interval '15 minutes'
      and j.state in ('queued','uploading')
      and j.not_before <= statement_timestamp()
      and exists (select 1 from public.flux_studio_assets v
        join public.flux_studio_assets q on q.organization_id=v.organization_id
          and q.production_id=v.production_id and q.attempt=v.attempt
        where v.organization_id=j.organization_id and v.production_id=j.production_id
          and v.kind='video' and v.sha256=j.sha256 and v.size_bytes=j.size_bytes
          and q.kind='quality' and q.sha256=j.quality_sha256)
      and exists (select 1 from public.flux_studio_youtube_public_approvals a
        where a.organization_id=j.organization_id and a.channel_id=j.channel_id and a.week_start=j.plan_week and a.active)
      and (j.lease_until is null or j.lease_until <= statement_timestamp())
    order by (j.session_ciphertext is not null) desc,j.not_before,j.created_at
    limit 1 for update of j skip locked
  )
  update public.flux_studio_youtube_jobs j
    set state='uploading',lease_id=p_lease_id,
      lease_until=statement_timestamp()+interval '6 minutes',updated_at=statement_timestamp()
    from candidate where j.id=candidate.id returning j.*;
$$;
revoke all on function public.claim_flux_studio_daily_release(uuid,text,uuid,date) from public,anon,authenticated,service_role;
grant execute on function public.claim_flux_studio_daily_release(uuid,text,uuid,date) to service_role;

