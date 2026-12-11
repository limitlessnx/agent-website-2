alter table public.gencouv_atlas_subscribers add column if not exists community_status text not null default 'unknown' check(community_status in ('unknown','member','not_member'));
alter table public.gencouv_atlas_subscribers add column if not exists community_update_id bigint;
alter table public.gencouv_atlas_subscribers add column if not exists community_joined_at timestamptz;

create function public.gencouv_atlas_record_membership(p_chat_id bigint,p_update_id bigint,p_is_member boolean,p_did_join boolean)
returns boolean language plpgsql security invoker set search_path=public as $$
declare changed integer;
begin
 update public.gencouv_atlas_subscribers set
  community_status=case when p_is_member then 'member' else 'not_member' end,
  community_update_id=p_update_id,
  community_joined_at=case when p_is_member and p_did_join then coalesce(community_joined_at,now()) else community_joined_at end
 where chat_id=p_chat_id and (community_update_id is null or community_update_id<p_update_id);
 get diagnostics changed = row_count; return changed=1;
end; $$;
revoke all on function public.gencouv_atlas_record_membership(bigint,bigint,boolean,boolean) from public,anon,authenticated;
grant execute on function public.gencouv_atlas_record_membership(bigint,bigint,boolean,boolean) to service_role;
