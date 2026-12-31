create function public.gencouv_atlas_capture_campaign(p_update_id bigint,p_actor bigint,p_text text,p_media_type text,p_media_file_id text)
returns table(campaign_id bigint,version integer)
language plpgsql security invoker set search_path=public as $$
declare new_id bigint;
begin
 if p_update_id is null or p_update_id<=0 or p_actor is null or p_actor<=0
  or p_text is null or length(btrim(p_text))=0
  or length(p_text)>(case when p_media_type='photo' then 650 else 3500 end)
  or (p_media_type is null and p_media_file_id is not null)
  or (p_media_type is not null and (p_media_type<>'photo' or p_media_file_id is null or length(p_media_file_id)>256)) then return; end if;
 insert into public.gencouv_atlas_reports(source_update_id,source_chat_id,original_text,media_type,media_file_id,broadcast_kind)
 values(p_update_id,p_actor,p_text,p_media_type,p_media_file_id,'campaign')
 on conflict(source_update_id) do nothing returning id into new_id;
 if new_id is null then return; end if;
 insert into public.gencouv_atlas_report_audit(report_id,version,actor_id,action)
 values(new_id,1,p_actor,'campaign_capture');
 return query select new_id,1;
end; $$;

revoke all on function public.gencouv_atlas_capture_campaign(bigint,bigint,text,text,text) from public,anon,authenticated;
grant execute on function public.gencouv_atlas_capture_campaign(bigint,bigint,text,text,text) to service_role;
