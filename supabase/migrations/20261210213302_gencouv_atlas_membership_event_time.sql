drop function public.gencouv_atlas_record_membership(bigint,bigint,boolean,boolean);
create function public.gencouv_atlas_record_membership(p_chat_id bigint,p_update_id bigint,p_is_member boolean,p_did_join boolean,p_event_at timestamptz)
returns boolean language plpgsql security invoker set search_path=public as $$
declare changed integer;
begin
 if p_event_at is null or p_event_at<'2013-01-01T00:00:00Z'::timestamptz or p_event_at>now()+interval '5 minutes' then return false; end if;
 update public.gencouv_atlas_subscribers set
  community_status=case when p_is_member then 'member' else 'not_member' end,
  community_update_id=p_update_id,
  community_joined_at=case when p_is_member and p_did_join and p_event_at>=created_at then coalesce(community_joined_at,p_event_at) else community_joined_at end
 where chat_id=p_chat_id and (community_update_id is null or community_update_id<p_update_id);
 get diagnostics changed = row_count; return changed=1;
end; $$;
revoke all on function public.gencouv_atlas_record_membership(bigint,bigint,boolean,boolean,timestamptz) from public,anon,authenticated;
grant execute on function public.gencouv_atlas_record_membership(bigint,bigint,boolean,boolean,timestamptz) to service_role;
