-- Disposable prototype, never a migration. Wraps the exact existing refresh SQL.
-- A verified subject and server-generated connection generation must be written
-- together with the Vault credentials by a separately verified OAuth writer.
create schema calendar_fence_fixture;
revoke all on schema calendar_fence_fixture from public;
grant usage on schema calendar_fence_fixture to service_role;

create function calendar_fence_fixture.bound_credentials(
  org uuid, integration uuid, generation uuid, subject text, lock_for_refresh boolean
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  i public.organization_integrations;
  b public.integration_secret_bindings;
  material jsonb;
begin
  if generation is null or nullif(btrim(subject),'') is null then return null; end if;
  -- Use the same row lock order as upsert and refresh. Never choose another
  -- integration by provider when the approved lookup fails.
  if lock_for_refresh then
    select * into i from public.organization_integrations
      where id=integration and organization_id=org and provider='google_calendar'
      for update;
  else
    select * into i from public.organization_integrations
      where id=integration and organization_id=org and provider='google_calendar'
      for share;
  end if;
  if not found or i.status <> 'connected'
    or i.configuration->'calendar_selection_pending' is distinct from 'false'::jsonb then
    return null;
  end if;
  select * into b from public.integration_secret_bindings
    where integration_id=i.id and organization_id=org for share;
  if not found then return null; end if;
  select decrypted_secret::jsonb into material from vault.decrypted_secrets where id=b.secret_id;
  if not found or material->>'connection_generation' is distinct from generation::text
    or material->>'verified_provider_subject' is distinct from subject then
    return null;
  end if;
  return material;
end
$$;
revoke all on function calendar_fence_fixture.bound_credentials(uuid,uuid,uuid,text,boolean) from public;
grant execute on function calendar_fence_fixture.bound_credentials(uuid,uuid,uuid,text,boolean) to service_role;

create function calendar_fence_fixture.refresh_bound(
  org uuid, integration uuid, generation uuid, subject text,
  token text, expires_at timestamptz
) returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if calendar_fence_fixture.bound_credentials(org,integration,generation,subject,true) is null then
    return false;
  end if;
  -- This fixture assumes the real unique organization/provider constraint.
  -- The exact legacy RPC locks the same integration before writing Vault.
  perform public.refresh_organization_integration_access_token(org,'google_calendar',token,expires_at);
  return true;
end
$$;
revoke all on function calendar_fence_fixture.refresh_bound(uuid,uuid,uuid,text,text,timestamptz) from public;
grant execute on function calendar_fence_fixture.refresh_bound(uuid,uuid,uuid,text,text,timestamptz) to service_role;
