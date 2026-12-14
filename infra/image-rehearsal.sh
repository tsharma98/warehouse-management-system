#!/usr/bin/env bash
# Local rehearsal of the production image: builds the Dockerfile, runs it with NODE_ENV=production
# against a disposable PostgreSQL that only accepts TLS and presents a certificate from a private CA
# (as Supabase does), migrates, seeds, fills the demo through the API and runs the smoke test.
# Leaves no container, network, image or file behind. This is NOT a hosted validation.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
id="wms-rehearsal-$$"
tmp="$(mktemp -d)"
cleanup() {
  docker rm -f "${id}-app" "${id}-db" >/dev/null 2>&1 || true
  docker network rm "$id" >/dev/null 2>&1 || true
  docker image rm "$id" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT
step() { printf '\n== %s\n' "$1"; }

for name in POSTGRES_PASSWORD WMS_MIGRATOR_PASSWORD WMS_RUNTIME_PASSWORD SEED_MANAGER_PASSWORD SEED_WORKER_PASSWORD; do
  value="$(openssl rand -hex 24)"
  export "${name}=${value}"
done
export SEED_MANAGER_USERNAME=manager SEED_WORKER_USERNAME=worker SEED_WAREHOUSE_CODE=DEMO SEED_WAREHOUSE_NAME='Demo Warehouse'

step "private CA and server certificate"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=Rehearsal CA" -keyout "$tmp/ca.key" -out "$tmp/ca.crt" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=db" -keyout "$tmp/server.key" -out "$tmp/server.csr" 2>/dev/null
printf 'subjectAltName=DNS:db\n' > "$tmp/san"
openssl x509 -req -in "$tmp/server.csr" -CA "$tmp/ca.crt" -CAkey "$tmp/ca.key" -CAcreateserial -days 2 -extfile "$tmp/san" -out "$tmp/server.crt" 2>/dev/null
cat > "$tmp/10-provision.sh" <<'INIT'
set -e
cp /tls/server.crt /tls/server.key "$PGDATA"/
chmod 600 "$PGDATA/server.key"
WMS_DATABASES=wms WMS_PROVISION_SQL=/wms-db/provision.sql bash /wms-db/provision.sh
printf 'local all all trust\nhostssl all all all scram-sha-256\n' > "$PGDATA/pg_hba.conf"
printf "ssl = on\n" >> "$PGDATA/postgresql.conf"
INIT

# The container's postgres user must be able to read the (throwaway) certificate and init script.
chmod 755 "$tmp" && chmod 644 "$tmp/server.key" && chmod 755 "$tmp/10-provision.sh"

step "image"
docker build --quiet --tag "$id" "$root" >/dev/null
docker network create "$id" >/dev/null
docker run -d --name "${id}-db" --network "$id" --network-alias db --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_PASSWORD -e WMS_MIGRATOR_PASSWORD -e WMS_RUNTIME_PASSWORD \
  -v "$tmp:/tls:ro" -v "$root/infra/db:/wms-db:ro" -v "$tmp/10-provision.sh:/docker-entrypoint-initdb.d/10.sh:ro" \
  postgres:17.12-alpine >/dev/null
for _ in $(seq 1 60); do
  docker logs "${id}-db" 2>&1 | grep -q 'init process complete' && docker exec "${id}-db" pg_isready -q -U postgres && break
  sleep 1
done
docker exec "${id}-db" pg_isready -q -U postgres || { docker logs "${id}-db" >&2; exit 1; }

DATABASE_SSL_CA="$(cat "$tmp/ca.crt")"
export DATABASE_SSL_CA DATABASE_SSL=verify-full
export DATABASE_URL="postgres://wms_runtime:${WMS_RUNTIME_PASSWORD}@db:5432/wms"
export MIGRATION_DATABASE_URL="postgres://wms_migrator:${WMS_MIGRATOR_PASSWORD}@db:5432/wms"
once() { docker run --rm --network "$id" "$@"; }

step "a certificate from an unknown CA is refused"
if once -e DATABASE_SSL -e MIGRATION_DATABASE_URL "$id" node apps/api/dist/src/db/cli/migrate.js >"$tmp/refused" 2>&1; then
  echo 'FAIL  connected without verifying the CA' >&2; exit 1
fi
grep -qi 'certificate' "$tmp/refused" || { echo 'FAIL  refused for another reason' >&2; cat "$tmp/refused" >&2; exit 1; }
echo 'PASS  refused'

step "migrate twice, then seed"
for _ in 1 2; do once -e DATABASE_SSL -e DATABASE_SSL_CA -e MIGRATION_DATABASE_URL "$id" node apps/api/dist/src/db/cli/migrate.js; done
once -e DATABASE_SSL -e DATABASE_SSL_CA -e DATABASE_URL -e SEED_MANAGER_PASSWORD -e SEED_WORKER_PASSWORD "$id" node apps/api/dist/src/db/cli/seed.js

step "application"
port="${REHEARSAL_PORT:-3300}"
docker run -d --name "${id}-app" --network "$id" -p "127.0.0.1:${port}:8080" -e PORT=8080 -e "APP_ORIGINS=http://localhost:${port}" -e TRUST_PROXY=1 \
  -e DATABASE_SSL -e DATABASE_SSL_CA -e DATABASE_URL "$id" >/dev/null
url="http://localhost:${port}"
for _ in $(seq 1 30); do curl -fsS "$url/api/v1/health" >/dev/null 2>&1 && break; sleep 1; done
cd "$root"
SMOKE_URL="$url" pnpm --silent smoke
DEMO_URL="$url" pnpm --silent demo:setup
DEMO_URL="$url" pnpm --silent demo:walkthrough | tail -1

step "graceful stop"
docker stop --time 15 "${id}-app" >/dev/null
[[ "$(docker inspect -f '{{.State.ExitCode}}' "${id}-app")" == 0 ]] || { echo 'FAIL  did not exit cleanly on SIGTERM' >&2; exit 1; }
echo 'PASS  exited cleanly on SIGTERM'
printf '\nImage rehearsal passed. This is not a hosted Railway or Supabase validation.\n'
