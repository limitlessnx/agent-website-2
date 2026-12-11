#!/usr/bin/env bash
set -euo pipefail

# Uses an isolated, network-disabled disposable container; never production.
atlas_container="atlas-postgres-test-${RANDOM}-$$"
atlas_tmp="$(mktemp -d)"
cleanup() {
  local result=$?
  if (( result != 0 )); then docker logs --tail 60 "$atlas_container" >&2 || true; fi
  docker rm -f "$atlas_container" >/dev/null 2>&1 || true
  rm -rf "$atlas_tmp"
}
trap cleanup EXIT
docker run -d --rm --network none --name "$atlas_container" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine@sha256:69bacad2d537e24ac7f3e54cf875c3f0c2e8a985a40db3f63d27ab777748cd67 >/dev/null
# The temporary init server listens only on its socket; wait for the final server.
for _ in $(seq 1 30); do
  if docker exec "$atlas_container" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$atlas_container" pg_isready -h 127.0.0.1 -U postgres >/dev/null
docker exec -i "$atlas_container" psql -U postgres -v ON_ERROR_STOP=1 -q <<'SQL'
create role anon; create role authenticated; create role service_role bypassrls;
SQL
for migration in supabase/migrations/*_gencouv_atlas_*.sql; do
  docker exec -i "$atlas_container" psql -U postgres -v ON_ERROR_STOP=1 -q < "$migration"
done
docker exec -i "$atlas_container" psql -U postgres -v ON_ERROR_STOP=1 -q <<'SQL'
select public.gencouv_atlas_enqueue(42,'Synthetic','tiktok_a',1,true,null,null,'{}'::jsonb);
select public.gencouv_atlas_enqueue(42,'Synthetic',null,3,null,null,null,'{}'::jsonb);
select public.gencouv_atlas_enqueue(42,'Synthetic',null,2,false,null,null,'{}'::jsonb);
do $$ begin
 if (select consent from public.gencouv_atlas_subscribers where chat_id=42) then raise exception 'Delayed unsubscribe was lost'; end if;
 if has_table_privilege('anon','public.gencouv_atlas_subscribers','SELECT') then raise exception 'Anonymous subscriber access'; end if;
 if has_function_privilege('authenticated','public.gencouv_atlas_report_control(bigint,integer,bigint,text,text,timestamptz)','EXECUTE') then raise exception 'Unprivileged report control'; end if;
end $$;
SQL
docker exec "$atlas_container" psql -U postgres -At -v ON_ERROR_STOP=1 -c 'select update_id from public.gencouv_atlas_claim(1)' > "$atlas_tmp/one" &
atlas_first=$!
docker exec "$atlas_container" psql -U postgres -At -v ON_ERROR_STOP=1 -c 'select update_id from public.gencouv_atlas_claim(1)' > "$atlas_tmp/two" &
atlas_second=$!
wait "$atlas_first"
wait "$atlas_second"
atlas_claims="$(cat "$atlas_tmp/one" "$atlas_tmp/two" | awk 'NF {n++} END {print n+0}')"
if [[ "$atlas_claims" != 1 ]]; then printf 'Expected exactly one concurrent claim; got %s\n' "$atlas_claims" >&2; exit 1; fi
printf 'Atlas migrations, consent ordering, permissions, and concurrent claim passed on disposable PostgreSQL 17.\n'
