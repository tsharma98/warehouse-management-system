-- Provisions the two WMS database roles and one database (idempotent).
--
--   wms_migrator  owns the database and schema `wms`; used only by `pnpm db:migrate`.
--   wms_runtime   used by the API and seed CLI; receives table privileges from migrations.
--
-- Run as a SUPERUSER (local Docker, CI service container): its ALTER ROLE ... NOSUPERUSER/
-- NOBYPASSRLS fails with 42501 for a non-superuser administrator.
-- Passwords are read from the environment, never from this file:
--   WMS_MIGRATOR_PASSWORD, WMS_RUNTIME_PASSWORD
-- and the target database name is passed as a psql variable: -v db_name=wms
-- For a managed host whose administrator is not a superuser (hosted Supabase), use
-- provision-managed.sql instead; see README.

\set ON_ERROR_STOP on
\getenv migrator_password WMS_MIGRATOR_PASSWORD
\getenv runtime_password WMS_RUNTIME_PASSWORD

SELECT 'CREATE ROLE wms_migrator' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'wms_migrator')
\gexec
SELECT 'CREATE ROLE wms_runtime' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'wms_runtime')
\gexec
SELECT format('ALTER ROLE wms_migrator WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L', :'migrator_password')
\gexec
SELECT format('ALTER ROLE wms_runtime WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L', :'runtime_password')
\gexec

SELECT format('CREATE DATABASE %I OWNER wms_migrator', :'db_name')
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'db_name')
\gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'db_name')
\gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO wms_runtime', :'db_name')
\gexec
