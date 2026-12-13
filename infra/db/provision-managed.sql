-- Provisions the two WMS roles inside an EXISTING managed database, as the provider's
-- non-superuser administrator (for example hosted Supabase, whose `postgres` role is not a
-- superuser). Idempotent. Connect to the target database and run:
--
--   psql "$ADMIN_URL" -X -f infra/db/provision-managed.sql
--
-- Passwords come from the environment, never from this file:
--   WMS_MIGRATOR_PASSWORD, WMS_RUNTIME_PASSWORD
--
-- The administrator needs CREATEROLE, and the right to grant CONNECT and CREATE on the
-- database (its owner or a holder of GRANT OPTION). Differences from provision.sql, which is
-- for a superuser (local Docker, CI):
--   * no CREATE DATABASE, and no REVOKE ... FROM PUBLIC on the provider's shared database;
--   * restrictive attributes are set only when a role is created. ALTER ROLE never touches
--     SUPERUSER/CREATEDB/REPLICATION/BYPASSRLS: a non-superuser cannot change them, even to NO*.
--     An existing role only has LOGIN and its password (re)set, and its attributes and
--     memberships are then verified, not altered;
--   * it ends with verify-provisioning.sql, which fails on any excess privilege.
-- Validated only against a simulated managed administrator (infra/db/managed-sim.sh), not
-- against hosted Supabase. Run the hosted smoke test before relying on it there.

\set ON_ERROR_STOP on
\getenv migrator_password WMS_MIGRATOR_PASSWORD
\getenv runtime_password WMS_RUNTIME_PASSWORD
\if :{?migrator_password}
\else
\set migrator_password ''
\endif
\if :{?runtime_password}
\else
\set runtime_password ''
\endif
SELECT length(:'migrator_password') > 0 AND length(:'runtime_password') > 0 AS wms_passwords_set \gset
\if :wms_passwords_set
\else
DO $$ BEGIN RAISE EXCEPTION 'Set WMS_MIGRATOR_PASSWORD and WMS_RUNTIME_PASSWORD (non-empty) in the environment'; END $$;
\endif

-- Existing roles first, so that roles created below are not altered right after creation.
-- (A CREATEROLE role may change LOGIN and PASSWORD of roles it holds ADMIN OPTION on.)
SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L', rolname,
              CASE rolname WHEN 'wms_migrator' THEN :'migrator_password' ELSE :'runtime_password' END)
FROM pg_roles WHERE rolname IN ('wms_migrator', 'wms_runtime') ORDER BY rolname
\gexec
SELECT format('CREATE ROLE wms_migrator WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'migrator_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'wms_migrator')
\gexec
SELECT format('CREATE ROLE wms_runtime WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'runtime_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'wms_runtime')
\gexec

-- wms_migrator creates and owns schema `wms` (the migrations grant wms_runtime what it needs).
SELECT format('GRANT CONNECT, CREATE ON DATABASE %I TO wms_migrator', current_database())
\gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO wms_runtime', current_database())
\gexec

\ir verify-provisioning.sql
