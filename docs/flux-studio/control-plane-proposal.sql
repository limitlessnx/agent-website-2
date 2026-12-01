-- Apply only after schema-proposal.sql in a staging test database.
begin;
create table public.flux_studio_weeks (
 organization_id uuid not null references public.flux_studio_workspaces(organization_id),
 week_start date not null check(extract(isodow from week_start)=1),
 manifest jsonb not null check(jsonb_typeof(manifest)='object'),
 created_at timestamptz not null default now(),
 primary key(organization_id,week_start)
);
create unique index flux_studio_one_daily_release on public.flux_studio_productions(organization_id,release_date);
create table public.flux_studio_events (
 organization_id uuid not null references public.flux_studio_workspaces(organization_id),
 id uuid not null default gen_random_uuid(),
 actor_user_id uuid not null,
 production_id uuid,
 action text not null check(action in ('week_imported','production_requested','production_held')),
 detail jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(),
 primary key(organization_id,id),
 foreign key(organization_id,production_id) references public.flux_studio_productions(organization_id,id)
);
alter table public.flux_studio_weeks enable row level security;
alter table public.flux_studio_events enable row level security;
revoke all on public.flux_studio_weeks,public.flux_studio_events from public,anon,authenticated,service_role;
grant select,insert on public.flux_studio_weeks,public.flux_studio_events to service_role;

create function public.flux_studio_assert_owner(p_org uuid,p_actor uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.organizations o join public.organization_memberships m on m.organization_id=o.id
 join public.membership_roles mr on mr.membership_id=m.id join public.roles r on r.id=mr.role_id and r.organization_id=o.id
 join public.flux_studio_workspaces w on w.organization_id=o.id
 where o.id=p_org and o.status='active' and m.user_id=p_actor and m.status='active' and r.slug='owner' and w.enabled)
 then raise exception 'Studio access denied' using errcode='42501'; end if;
end $$;
create function public.flux_studio_import_week(p_org uuid,p_actor uuid,p_manifest jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare w date; old jsonb; v jsonb; i integer; expected text[]:=array['task','atmosphere','identity','task','atmosphere','task','identity'];
begin
 perform public.flux_studio_assert_owner(p_org,p_actor);
 perform 1 from public.flux_studio_workspaces where organization_id=p_org for update;
 perform public.flux_studio_assert_owner(p_org,p_actor);
 if p_manifest is null or octet_length(p_manifest::text)>262144 or jsonb_typeof(p_manifest->'videos') is distinct from 'array' then raise exception 'Invalid manifest'; end if;
 if jsonb_array_length(p_manifest->'videos')<>7 then raise exception 'Seven videos required'; end if;
 w:=(p_manifest->>'week')::date;
 if w is null or extract(isodow from w)<>1 then raise exception 'Monday required'; end if;
 for i in 0..6 loop
  v:=p_manifest->'videos'->i;
  if (v->>'video_id') is distinct from (w::text||'-'||lpad((i+1)::text,2,'0')) or (v->>'publish_date')::date is distinct from w+i or (v->>'angle') is distinct from expected[i+1] or (v->'publish') is distinct from 'false'::jsonb
  or coalesce(v->>'collection','') not in ('tokyo','study','work','focus','lounge','meditation','rainy','afro')
  or coalesce(v->>'variant','') not in ('baseline','atmospheric')
  or (v->>'series') is distinct from (array['LOCKED IN','3AM','CEO MODE','FOCUS MODE','3AM','FLOW STATE','FOCUS MODE'])[i+1]
  or coalesce((v->>'duration')::integer,0) not in (1800,3600,5400,7200,10800)
  or coalesce(length(trim(v->>'title')),0) not between 1 and 200
  then raise exception 'Invalid video at index %',i; end if;
 end loop;
 if (select count(distinct lower(trim(item->>'title'))) from jsonb_array_elements(p_manifest->'videos') item)<>7 then raise exception 'Duplicate titles'; end if;
 select manifest into old from public.flux_studio_weeks where organization_id=p_org and week_start=w;
 if found then
  if old is distinct from p_manifest then raise exception 'Week already exists with different content'; end if;
  return jsonb_build_object('status','unchanged','count',7);
 end if;
 insert into public.flux_studio_weeks(organization_id,week_start,manifest) values(p_org,w,p_manifest);
 insert into public.flux_studio_productions(organization_id,external_id,title,series,release_date,duration_seconds)
 select p_org,item->>'video_id',item->>'title',item->>'series',(item->>'publish_date')::date,(item->>'duration')::integer from jsonb_array_elements(p_manifest->'videos') item;
 insert into public.flux_studio_events(organization_id,actor_user_id,action,detail) values(p_org,p_actor,'week_imported',jsonb_build_object('week',w,'count',7));
 return jsonb_build_object('status','imported','count',7);
end $$;
create function public.flux_studio_request_state(p_org uuid,p_actor uuid,p_production uuid,p_action text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare old text; next_status text; event_name text;
begin
 perform public.flux_studio_assert_owner(p_org,p_actor);
 perform 1 from public.flux_studio_workspaces where organization_id=p_org for update;
 perform public.flux_studio_assert_owner(p_org,p_actor);
 select status into old from public.flux_studio_productions where organization_id=p_org and id=p_production for update;
 if not found then raise exception 'Production not found'; end if;
 if p_action='request' and old='planned' then next_status:='queued';event_name:='production_requested';
 elsif p_action='hold' and old in ('planned','queued','review') then next_status:='held';event_name:='production_held';
 else raise exception 'Invalid state transition'; end if;
 update public.flux_studio_productions set status=next_status where organization_id=p_org and id=p_production;
 insert into public.flux_studio_events(organization_id,actor_user_id,production_id,action,detail)
 values(p_org,p_actor,p_production,event_name,jsonb_build_object('from',old,'to',next_status,'dispatch',false));
 return jsonb_build_object('status',next_status,'dispatch',false);
end $$;
revoke all on function public.flux_studio_assert_owner(uuid,uuid),public.flux_studio_import_week(uuid,uuid,jsonb),public.flux_studio_request_state(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.flux_studio_assert_owner(uuid,uuid),public.flux_studio_import_week(uuid,uuid,jsonb),public.flux_studio_request_state(uuid,uuid,uuid,text) to service_role;
commit;
