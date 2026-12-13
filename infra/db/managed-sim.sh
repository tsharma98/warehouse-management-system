#!/usr/bin/env bash
# SIMULATED managed-host provisioning check (FOUNDATION-001-FIX-001, F-04). Repeatable; needs
# docker and the installed workspace dependencies. Leaves no container, volume or file behind.
#
# Each scenario runs in its own disposable postgres:17.12-alpine container (data on tmpfs, port
# bound to 127.0.0.1). The managed scenarios stand up a simulated provider: an administrator that
# is NOT a superuser but has CREATEROLE and owns the target database, Data-API-style roles anon,
# authenticated and service_role, and a provider table readable by PUBLIC.
#   minimal  administrator: LOGIN CREATEROLE
#   broad    administrator: LOGIN CREATEROLE CREATEDB REPLICATION BYPASSRLS, and
#            createrole_self_grant = 'set, inherit' (it inherits the roles it creates)
#   local    the superuser recipe (provision.sh, used by Docker and CI), which the verifier
#            must accept too
# A managed scenario checks that:
#   * provision-managed.sql succeeds as that administrator and is idempotent;
#   * the superuser-only provision.sql is refused there with 42501 (the review's reproduction);
#   * `pnpm db:migrate` and `pnpm db:seed` work with the provisioned roles, even with hostile
#     default privileges present;
#   * verify-provisioning.sql passes, and detects each violation deliberately introduced;
#   * the runtime and API roles are refused DDL, history mutation and private-schema access.
#
# This is NOT a Supabase execution. Provider-specific roles, grants, extensions, connection
# poolers and settings are not modelled, so passing here does not show hosted compatibility.
# Only the hosted smoke test can establish that.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
image="postgres:17.12-alpine"
containers=()
container=""
port=""
db=""
passes=0

cleanup() {
  local c
  for c in ${containers[@]+"${containers[@]}"}; do docker rm -f "$c" >/dev/null 2>&1 || true; done
}
trap cleanup EXIT

# Fresh random secrets per run. They reach docker as `-e NAME` (value taken from this
# environment), never on a command line or in the output.
for name in POSTGRES_PASSWORD WMS_MIGRATOR_PASSWORD WMS_RUNTIME_PASSWORD SEED_MANAGER_PASSWORD SEED_WORKER_PASSWORD; do
  value="$(openssl rand -hex 24)"
  export "${name}=${value}"
done
# Explicit app settings: values from the environment take precedence over the repository .env.
export NODE_ENV=development DATABASE_SSL=disable DATABASE_SSL_CA='' \
  SEED_WAREHOUSE_CODE=SIM SEED_WAREHOUSE_NAME='Managed Simulation' SEED_WAREHOUSE_TIMEZONE=Asia/Kolkata \
  SEED_MANAGER_USERNAME=manager SEED_WORKER_USERNAME=worker

pass() { passes=$((passes + 1)); printf 'PASS  %s\n' "$1"; }
fail() {
  printf 'FAIL  %s\n' "$1" >&2
  if [[ -n "${2:-}" ]]; then printf '%s\n' "$2" >&2; fi
  exit 1
}

# psql inside the container, over its local socket.
sql() { # user database statement
  docker exec -e WMS_MIGRATOR_PASSWORD -e WMS_RUNTIME_PASSWORD "$container" \
    psql -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -U "$1" -d "$2" -c "$3"
}
sql_file() { # user database file [psql options...]
  local user=$1 database=$2 file=$3
  shift 3
  docker exec -e WMS_MIGRATOR_PASSWORD -e WMS_RUNTIME_PASSWORD "$container" \
    psql -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -U "$user" -d "$database" "$@" -f "$file"
}
sql_stdin() { # user database < script
  docker exec -i "$container" psql -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -U "$1" -d "$2"
}
sql_value() { # user database query
  docker exec "$container" psql -X -q -At -v ON_ERROR_STOP=1 -U "$1" -d "$2" -c "$3"
}
verify_as() { sql_file "$1" "$db" /wms-db/verify-provisioning.sql; }

# The application CLIs on the host, over TCP with password authentication.
url() { printf 'postgres://%s:%s@127.0.0.1:%s/%s' "$1" "$2" "$port" "$db"; }
app() { # pnpm-script url-variable url
  (cd "$repo_root" && env "$2=$3" pnpm --silent --filter @wms/api "$1")
}

expect_ok() { # label command...
  local label=$1 out
  shift
  if out=$("$@" 2>&1); then pass "$label"; else fail "$label" "$out"; fi
}
expect_fail() { # label expected-text command...
  local label=$1 expected=$2 out
  shift 2
  if out=$("$@" 2>&1); then fail "${label}: succeeded, but a failure containing '${expected}' was expected" "$out"; fi
  grep -qF -- "$expected" <<<"$out" || fail "${label}: failed without '${expected}'" "$out"
  pass "$label"
}
expect_value() { # label expected command...
  local label=$1 expected=$2 out
  shift 2
  out=$("$@" 2>&1) || fail "$label" "$out"
  [[ "$out" == "$expected" ]] || fail "${label}: expected '${expected}', got '${out}'"
  pass "$label"
}

start_container() { # scenario
  local attempt
  container="wms-managed-sim-$1-$$"
  docker run -d --name "$container" -e POSTGRES_PASSWORD -p 127.0.0.1::5432 \
    --tmpfs /var/lib/postgresql/data -v "${repo_root}/infra/db:/wms-db:ro" "$image" >/dev/null
  containers+=("$container")
  # TCP readiness: the image's initialisation server listens on the socket only.
  for ((attempt = 0; attempt < 120; attempt++)); do
    if docker exec "$container" pg_isready -q -h 127.0.0.1 -U postgres; then break; fi
    sleep 0.5
  done
  docker exec "$container" pg_isready -q -h 127.0.0.1 -U postgres || fail "$1: PostgreSQL did not become ready"
  port="$(docker port "$container" 5432/tcp | head -n 1 | sed 's/.*://')"
}

# Applies a violation, expects the verifier to report it, then reverts it.
violation() { # label apply-sql revert-sql expected-problem
  local out
  out=$(sql postgres "$db" "$2" 2>&1) || fail "$1: could not apply the violation" "$out"
  if out=$(verify_as managed_admin 2>&1); then fail "$1: the verifier passed despite the violation" "$out"; fi
  grep -qF -- "problem: $4" <<<"$out" || fail "$1: the verifier did not report 'problem: $4'" "$out"
  out=$(sql postgres "$db" "$3" 2>&1) || fail "$1: could not revert the violation" "$out"
  pass "$1"
}

managed_scenario() { # scenario admin-attributes createrole_self_grant
  local label=$1 attributes=$2 self_grant=$3 out probe role remaining
  db=managed_sim
  printf '\n== %s: administrator %s%s (simulated managed host)\n' "$label" "$attributes" \
    "${self_grant:+, createrole_self_grant = '${self_grant}'}"
  start_container "$label"

  expect_ok "${label}: simulated provider set up" sql_stdin postgres postgres <<SQL
CREATE ROLE managed_admin WITH ${attributes};
${self_grant:+ALTER ROLE managed_admin SET createrole_self_grant = '${self_grant}';}
CREATE DATABASE ${db} OWNER managed_admin;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
\connect ${db}
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TABLE public.provider_settings (name text PRIMARY KEY);
GRANT SELECT ON public.provider_settings TO PUBLIC;
SQL
  expect_value "${label}: administrator is not a superuser" "f" \
    sql_value postgres postgres "SELECT rolsuper FROM pg_roles WHERE rolname = 'managed_admin'"

  # Provisioning.
  expect_fail "${label}: provision-managed.sql refuses to run without passwords" "WMS_MIGRATOR_PASSWORD" \
    docker exec "$container" psql -X -q -v VERBOSITY=verbose -U managed_admin -d "$db" -f /wms-db/provision-managed.sql
  expect_value "${label}: ... and created no role" "0" \
    sql_value postgres postgres "SELECT count(*) FROM pg_roles WHERE rolname IN ('wms_migrator', 'wms_runtime')"
  expect_ok "${label}: provision-managed.sql as the administrator (verifier included)" \
    sql_file managed_admin "$db" /wms-db/provision-managed.sql
  expect_ok "${label}: provision-managed.sql rerun (idempotent)" \
    sql_file managed_admin "$db" /wms-db/provision-managed.sql
  expect_fail "${label}: superuser-only provision.sql is refused (review F-04 reproduction)" \
    "42501: permission denied to alter role" sql_file managed_admin "$db" /wms-db/provision.sql -v db_name="$db"
  expect_ok "${label}: verifier still passes after the refused recipe" verify_as managed_admin

  # Migration with hostile provider-side default privileges for the migration owner.
  expect_ok "${label}: hostile default privileges for wms_migrator added" sql postgres "$db" \
    "ALTER DEFAULT PRIVILEGES FOR ROLE wms_migrator GRANT ALL ON TABLES TO anon, authenticated, service_role;
     ALTER DEFAULT PRIVILEGES FOR ROLE wms_migrator GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role"
  expect_fail "${label}: verifier reports the hostile default privileges" \
    "problem: default privileges of wms_migrator grant" verify_as managed_admin
  expect_ok "${label}: pnpm db:migrate as wms_migrator" \
    app db:migrate MIGRATION_DATABASE_URL "$(url wms_migrator "$WMS_MIGRATOR_PASSWORD")"
  expect_ok "${label}: pnpm db:migrate rerun (no pending migrations)" \
    app db:migrate MIGRATION_DATABASE_URL "$(url wms_migrator "$WMS_MIGRATOR_PASSWORD")"
  if out=$(verify_as managed_admin 2>&1); then fail "${label}: verifier ignored the hostile defaults" "$out"; fi
  remaining=$(grep 'problem: ' <<<"$out" | grep -vF 'problem: default privileges of wms_migrator grant' || true)
  [[ -z "$remaining" ]] || fail "${label}: the migration left privileges beyond the hostile defaults" "$remaining"
  pass "${label}: migration revoked every privilege the hostile defaults gave on schema wms objects"
  expect_ok "${label}: hostile default privileges removed" sql postgres "$db" \
    "ALTER DEFAULT PRIVILEGES FOR ROLE wms_migrator REVOKE ALL ON TABLES FROM anon, authenticated, service_role;
     ALTER DEFAULT PRIVILEGES FOR ROLE wms_migrator REVOKE ALL ON FUNCTIONS FROM anon, authenticated, service_role"
  expect_ok "${label}: verifier passes after migration" verify_as managed_admin
  expect_ok "${label}: pnpm db:seed as wms_runtime" \
    app db:seed DATABASE_URL "$(url wms_runtime "$WMS_RUNTIME_PASSWORD")"
  expect_value "${label}: seed wrote the simulated database" "SIM 2" sql_value postgres "$db" \
    "SELECT w.code || ' ' || (SELECT count(*) FROM wms.users) FROM wms.warehouses w"
  expect_ok "${label}: provision-managed.sql rerun after migration (idempotent)" \
    sql_file managed_admin "$db" /wms-db/provision-managed.sql

  # Least privilege in practice.
  for probe in \
    "CREATE TABLE wms.probe (id int)" \
    "CREATE TABLE public.probe (id int)" \
    "CREATE SCHEMA probe" \
    "UPDATE wms.audit_events SET action = action" \
    "DELETE FROM wms.operations" \
    "DELETE FROM wms.users" \
    "TRUNCATE wms.user_sessions" \
    "SELECT count(*) FROM wms.migrations" \
    "ALTER TABLE wms.audit_events DISABLE TRIGGER audit_events_append_only" \
    "SET ROLE wms_migrator"; do
    expect_fail "${label}: wms_runtime refused: ${probe}" "42501" sql wms_runtime "$db" "$probe"
  done
  for role in anon authenticated service_role; do
    expect_fail "${label}: ${role} refused: SELECT on wms.users" "42501" \
      sql postgres "$db" "SET ROLE ${role}; SELECT count(*) FROM wms.users"
  done

  # The verifier detects each violation (applied by the simulated provider superuser).
  violation "${label}: detects BYPASSRLS on wms_runtime" \
    "ALTER ROLE wms_runtime BYPASSRLS" "ALTER ROLE wms_runtime NOBYPASSRLS" "role wms_runtime: has BYPASSRLS"
  violation "${label}: detects NOLOGIN on wms_migrator" \
    "ALTER ROLE wms_migrator NOLOGIN" "ALTER ROLE wms_migrator LOGIN" "role wms_migrator: cannot log in"
  violation "${label}: detects an inherited role membership" \
    "GRANT pg_read_all_data TO wms_runtime" "REVOKE pg_read_all_data FROM wms_runtime" \
    "role wms_runtime is a member of pg_read_all_data"
  violation "${label}: detects an API role able to act as wms_runtime" \
    "GRANT wms_runtime TO anon" "REVOKE wms_runtime FROM anon" "role wms_runtime is granted to anon"
  violation "${label}: detects CREATE on the database for wms_runtime" \
    "GRANT CREATE ON DATABASE ${db} TO wms_runtime" "REVOKE CREATE ON DATABASE ${db} FROM wms_runtime" \
    "wms_runtime has CREATE on database ${db}"
  violation "${label}: detects CREATE on schema public for wms_runtime" \
    "GRANT CREATE ON SCHEMA public TO wms_runtime" "REVOKE CREATE ON SCHEMA public FROM wms_runtime" \
    "wms_runtime can create objects in schema public"
  violation "${label}: detects CREATE on schema wms for wms_runtime" \
    "GRANT CREATE ON SCHEMA wms TO wms_runtime" "REVOKE CREATE ON SCHEMA wms FROM wms_runtime" \
    "schema wms grants CREATE to wms_runtime"
  violation "${label}: detects default privileges in schema wms" \
    "ALTER DEFAULT PRIVILEGES FOR ROLE wms_migrator IN SCHEMA wms GRANT SELECT ON TABLES TO anon" \
    "ALTER DEFAULT PRIVILEGES FOR ROLE wms_migrator IN SCHEMA wms REVOKE SELECT ON TABLES FROM anon" \
    "default privileges of wms_migrator in schema wms grant SELECT to anon"
  violation "${label}: detects an API role table grant" \
    "GRANT SELECT ON wms.users TO anon" "REVOKE SELECT ON wms.users FROM anon" "wms.users grants SELECT to anon"
  violation "${label}: detects an API role column grant" \
    "GRANT SELECT (username) ON wms.users TO authenticated" \
    "REVOKE SELECT (username) ON wms.users FROM authenticated" \
    "column wms.users.username grants SELECT to authenticated"
  violation "${label}: detects DELETE on history for wms_runtime" \
    "GRANT DELETE ON wms.operations TO wms_runtime" "REVOKE DELETE ON wms.operations FROM wms_runtime" \
    "wms.operations grants DELETE to wms_runtime"
  violation "${label}: detects UPDATE on history for wms_runtime" \
    "GRANT UPDATE ON wms.audit_events TO wms_runtime" "REVOKE UPDATE ON wms.audit_events FROM wms_runtime" \
    "wms.audit_events grants UPDATE to wms_runtime"
  violation "${label}: detects TRUNCATE for wms_runtime" \
    "GRANT TRUNCATE ON wms.user_sessions TO wms_runtime" "REVOKE TRUNCATE ON wms.user_sessions FROM wms_runtime" \
    "wms.user_sessions grants TRUNCATE to wms_runtime"
  violation "${label}: detects PUBLIC EXECUTE on the history trigger function" \
    "GRANT EXECUTE ON FUNCTION wms.reject_history_mutation() TO PUBLIC" \
    "REVOKE EXECUTE ON FUNCTION wms.reject_history_mutation() FROM PUBLIC" \
    "function wms.reject_history_mutation() grants EXECUTE to PUBLIC"
  violation "${label}: detects a disabled append-only trigger" \
    "ALTER TABLE wms.audit_events DISABLE TRIGGER audit_events_append_only" \
    "ALTER TABLE wms.audit_events ENABLE TRIGGER audit_events_append_only" \
    "append-only trigger on wms.audit_events is missing, disabled or incomplete"
  violation "${label}: detects a wms relation owned by wms_runtime" \
    "ALTER TABLE wms.warehouses OWNER TO wms_runtime" \
    "ALTER TABLE wms.warehouses OWNER TO wms_migrator; GRANT SELECT, INSERT, UPDATE ON wms.warehouses TO wms_runtime" \
    "relation wms.warehouses is owned by wms_runtime"
  expect_ok "${label}: verifier passes again once every violation is reverted" verify_as managed_admin
}

local_scenario() {
  db=wms_local
  printf '\n== local: superuser recipe (provision.sh, as used by Docker and CI)\n'
  start_container local
  expect_ok "local: provision.sh as the superuser" docker exec -e WMS_MIGRATOR_PASSWORD -e WMS_RUNTIME_PASSWORD \
    -e WMS_DATABASES="$db" -e WMS_PROVISION_SQL=/wms-db/provision.sql "$container" bash /wms-db/provision.sh
  expect_ok "local: verifier passes before migration" verify_as postgres
  expect_ok "local: pnpm db:migrate as wms_migrator" \
    app db:migrate MIGRATION_DATABASE_URL "$(url wms_migrator "$WMS_MIGRATOR_PASSWORD")"
  expect_ok "local: verifier passes after migration" verify_as postgres
}

managed_scenario minimal "LOGIN CREATEROLE" ""
managed_scenario broad "LOGIN CREATEROLE CREATEDB REPLICATION BYPASSRLS" "set, inherit"
local_scenario
printf '\nAll %d checks passed. SIMULATION ONLY: this is not a hosted Supabase validation.\n' "$passes"
