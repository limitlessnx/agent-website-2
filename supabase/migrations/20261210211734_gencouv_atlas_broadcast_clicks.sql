alter table public.gencouv_atlas_broadcast_deliveries add column click_token uuid not null default gen_random_uuid();
alter table public.gencouv_atlas_broadcast_deliveries add column clicked_at timestamptz;
create unique index gencouv_atlas_broadcast_click_token on public.gencouv_atlas_broadcast_deliveries(click_token);

-- Leave room in Telegram's media caption for the full preview, safety context,
-- an administrator note and the tracking explanation.
create or replace function public.gencouv_atlas_capture_report(p_update_id bigint,p_source_chat bigint,p_actor bigint,p_text text,p_media_type text,p_media_file_id text)
returns boolean language plpgsql security invoker set search_path=public as $$
declare report_id bigint;
begin
 if p_text is null or length(btrim(p_text))=0 or length(p_text)>(case when p_media_type is null then 3100 else 550 end) then return false; end if;
 if p_media_type is not null and (p_media_type not in ('photo','video') or p_media_file_id is null or length(p_media_file_id)>256) then return false; end if;
 if p_media_type is null and p_media_file_id is not null then return false; end if;
 insert into public.gencouv_atlas_reports(source_update_id,source_chat_id,original_text,media_type,media_file_id)
 values(p_update_id,p_source_chat,p_text,p_media_type,p_media_file_id) on conflict(source_update_id) do nothing returning id into report_id;
 if report_id is null then return false; end if;
 insert into public.gencouv_atlas_report_audit(report_id,version,actor_id,action) values(report_id,1,p_actor,'capture');
 return true;
end; $$;

create function public.gencouv_atlas_track_broadcast_click(p_token uuid) returns boolean language plpgsql security invoker set search_path=public as $$
declare changed integer;
begin
 update public.gencouv_atlas_broadcast_deliveries set clicked_at=now() where click_token=p_token and clicked_at is null and state in ('sending','sent','uncertain');
 get diagnostics changed=row_count;return changed=1;
end; $$;

create or replace function public.gencouv_atlas_broadcast_summary(p_id bigint) returns jsonb language sql security invoker set search_path=public as $$
 select jsonb_build_object('recipients',count(*),'accepted',count(*) filter(where d.state='sent'),'failed',count(*) filter(where d.state='failed'),
 'uncertain',count(*) filter(where d.state='uncertain'),'skipped',count(*) filter(where d.state='skipped'),
 'clicked_links',count(*) filter(where d.clicked_at is not null),
 'joins_after_acceptance',count(*) filter(where d.sent_at is not null and s.community_joined_at>=d.sent_at))
 from public.gencouv_atlas_broadcast_deliveries d join public.gencouv_atlas_subscribers s on s.chat_id=d.chat_id where d.report_id=p_id;
$$;
create function public.gencouv_atlas_recent_report_metrics()
returns table(report_id bigint,recipients bigint,accepted bigint,clicked_links bigint,joins_after_acceptance bigint)
language sql security invoker set search_path=public as $$
 with recent as (select id from public.gencouv_atlas_reports order by created_at desc,id desc limit 20)
 select r.id,count(d.id),count(d.id) filter(where d.state='sent'),count(d.id) filter(where d.clicked_at is not null),
 count(d.id) filter(where d.sent_at is not null and s.community_joined_at>=d.sent_at)
 from recent r left join public.gencouv_atlas_broadcast_deliveries d on d.report_id=r.id
 left join public.gencouv_atlas_subscribers s on s.chat_id=d.chat_id group by r.id;
$$;
revoke all on function public.gencouv_atlas_track_broadcast_click(uuid) from public,anon,authenticated;
grant execute on function public.gencouv_atlas_track_broadcast_click(uuid) to service_role;
revoke all on function public.gencouv_atlas_recent_report_metrics() from public,anon,authenticated;
grant execute on function public.gencouv_atlas_recent_report_metrics() to service_role;
