#!/usr/bin/env bash
# Creates the WMS roles and databases by running provision.sql once per database.
#
#   WMS_DATABASES           space-separated database names (default: "wms wms_test wms_e2e")
#   WMS_MIGRATOR_PASSWORD   password for wms_migrator (required)
#   WMS_RUNTIME_PASSWORD    password for wms_runtime (required)
#   WMS_DB_ADMIN_URL        admin connection URL; when unset, connects as $POSTGRES_USER over
#                           the local socket (how the Docker image runs init scripts)
#
# Used by docker-compose (as an init script) and by CI against its service container.
set -euo pipefail

: "${WMS_MIGRATOR_PASSWORD:?WMS_MIGRATOR_PASSWORD is required}"
: "${WMS_RUNTIME_PASSWORD:?WMS_RUNTIME_PASSWORD is required}"
export WMS_MIGRATOR_PASSWORD WMS_RUNTIME_PASSWORD

sql_file="${WMS_PROVISION_SQL:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/provision.sql}"

for db in ${WMS_DATABASES:-wms wms_test wms_e2e}; do
  echo "provisioning database ${db}"
  if [[ -n "${WMS_DB_ADMIN_URL:-}" ]]; then
    psql -X -q "${WMS_DB_ADMIN_URL}" -v db_name="${db}" -f "${sql_file}"
  else
    psql -X -q --username "${POSTGRES_USER:-postgres}" --dbname postgres -v db_name="${db}" -f "${sql_file}"
  fi
done
