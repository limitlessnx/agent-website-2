-- Isolated model around exact integration binding, upsert and refresh SQL.
create schema if not exists auth;
create function auth.role() returns text language sql as $$ select 'service_role'::text $$;
create schema vault;
create table vault.decrypted_secrets(id uuid primary key, decrypted_secret text not null);
create function vault.create_secret(value text, text, text, uuid) returns uuid language sql as $$
  insert into vault.decrypted_secrets values(gen_random_uuid(),value) returning id
$$;
create function vault.update_secret(secret uuid, value text, text, text, uuid) returns void language sql as $$
  update vault.decrypted_secrets set decrypted_secret=value where id=secret
$$;
create table public.organization_integrations(
  id uuid primary key, organization_id uuid not null references public.organizations,
  provider text not null, display_name text not null default 'Fixture', status text not null,
  configuration jsonb not null default '{}', health jsonb, credential_reference text,
  updated_at timestamptz, last_checked_at timestamptz, unique(organization_id,provider)
);
