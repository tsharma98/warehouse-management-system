import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * FOUNDATION-001: identity, membership, session and append-only history tables.
 *
 * Runs as the migration owner role (wms_migrator), which owns schema `wms`. The runtime
 * role (wms_runtime) receives only the DML it needs; it has no DDL, no DELETE and no
 * TRUNCATE anywhere, and only SELECT/INSERT on the append-only history tables.
 * Inventory tables are deliberately absent: they belong to INV-CORE.
 */
const UP = [
  `DO $$
   BEGIN
     IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'wms_runtime') THEN
       RAISE EXCEPTION 'Role wms_runtime is missing: provision database roles first (infra/db/provision.sql)';
     END IF;
   END $$`,

  `REVOKE ALL ON SCHEMA wms FROM PUBLIC`,
  `GRANT USAGE ON SCHEMA wms TO wms_runtime`,

  `CREATE TABLE wms.warehouses (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     code text NOT NULL,
     name text NOT NULL,
     timezone text NOT NULL,
     currency text NOT NULL DEFAULT 'INR',
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now(),
     CONSTRAINT warehouses_code_uq UNIQUE (code),
     CONSTRAINT warehouses_code_ck CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
     CONSTRAINT warehouses_name_ck CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
     CONSTRAINT warehouses_timezone_ck CHECK (char_length(timezone) BETWEEN 1 AND 64),
     CONSTRAINT warehouses_currency_ck CHECK (currency ~ '^[A-Z]{3}$')
   )`,

  `CREATE TABLE wms.users (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     username text NOT NULL,
     display_name text NOT NULL,
     password_hash text NOT NULL,
     active boolean NOT NULL DEFAULT true,
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now(),
     CONSTRAINT users_username_uq UNIQUE (username),
     CONSTRAINT users_username_ck CHECK (username ~ '^[a-z0-9][a-z0-9._-]{2,63}$'),
     CONSTRAINT users_display_name_ck CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 120),
     CONSTRAINT users_password_hash_ck CHECK (password_hash LIKE '$argon2id$%')
   )`,

  `CREATE TABLE wms.user_sessions (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     user_id uuid NOT NULL REFERENCES wms.users (id),
     token_hash text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),
     expires_at timestamptz NOT NULL,
     revoked_at timestamptz,
     CONSTRAINT user_sessions_token_hash_uq UNIQUE (token_hash),
     CONSTRAINT user_sessions_token_hash_ck CHECK (token_hash ~ '^[0-9a-f]{64}$'),
     CONSTRAINT user_sessions_expiry_ck CHECK (expires_at > created_at),
     CONSTRAINT user_sessions_revoked_ck CHECK (revoked_at IS NULL OR revoked_at >= created_at)
   )`,
  `CREATE INDEX user_sessions_user_id_idx ON wms.user_sessions (user_id)`,

  `CREATE TABLE wms.warehouse_memberships (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     warehouse_id uuid NOT NULL REFERENCES wms.warehouses (id),
     user_id uuid NOT NULL REFERENCES wms.users (id),
     role text NOT NULL,
     active boolean NOT NULL DEFAULT true,
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now(),
     CONSTRAINT warehouse_memberships_warehouse_user_uq UNIQUE (warehouse_id, user_id),
     CONSTRAINT warehouse_memberships_role_ck CHECK (role IN ('MANAGER', 'WORKER'))
   )`,
  `CREATE INDEX warehouse_memberships_user_id_idx ON wms.warehouse_memberships (user_id)`,

  // Business command results for idempotent replay (FOUNDATION-002 implements the protocol).
  `CREATE TABLE wms.operations (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     warehouse_id uuid NOT NULL REFERENCES wms.warehouses (id),
     actor_user_id uuid NOT NULL REFERENCES wms.users (id),
     idempotency_key uuid NOT NULL,
     command text NOT NULL,
     target text NOT NULL,
     request_hash text NOT NULL,
     http_status smallint NOT NULL,
     result jsonb NOT NULL,
     reason text,
     created_at timestamptz NOT NULL DEFAULT now(),
     CONSTRAINT operations_key_uq UNIQUE (warehouse_id, actor_user_id, idempotency_key),
     CONSTRAINT operations_http_status_ck CHECK (http_status BETWEEN 100 AND 599)
   )`,
  `CREATE INDEX operations_actor_user_id_idx ON wms.operations (actor_user_id)`,

  `CREATE TABLE wms.audit_events (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     operation_id uuid NOT NULL REFERENCES wms.operations (id),
     entity_type text NOT NULL,
     entity_id uuid NOT NULL,
     action text NOT NULL,
     before jsonb,
     after jsonb,
     created_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX audit_events_operation_id_idx ON wms.audit_events (operation_id)`,
  `CREATE INDEX audit_events_entity_idx ON wms.audit_events (entity_type, entity_id)`,

  // Append-only enforcement, second layer: rejects row UPDATE/DELETE for every role,
  // including the owner. The first layer is that the runtime role lacks the privileges.
  `CREATE FUNCTION wms.reject_history_mutation() RETURNS trigger
     LANGUAGE plpgsql AS $$
   BEGIN
     RAISE EXCEPTION 'wms.% is append-only: % is not permitted', TG_TABLE_NAME, TG_OP
       USING ERRCODE = 'restrict_violation';
   END $$`,
  `REVOKE ALL ON FUNCTION wms.reject_history_mutation() FROM PUBLIC`,
  `CREATE TRIGGER operations_append_only BEFORE UPDATE OR DELETE ON wms.operations
     FOR EACH ROW EXECUTE FUNCTION wms.reject_history_mutation()`,
  `CREATE TRIGGER audit_events_append_only BEFORE UPDATE OR DELETE ON wms.audit_events
     FOR EACH ROW EXECUTE FUNCTION wms.reject_history_mutation()`,

  `GRANT SELECT, INSERT, UPDATE ON wms.warehouses, wms.users, wms.user_sessions, wms.warehouse_memberships
     TO wms_runtime`,
  `GRANT SELECT, INSERT ON wms.operations, wms.audit_events TO wms_runtime`,

  // Hosted Supabase exposes anon/authenticated/service_role to its Data API. Make sure none
  // of them can reach the private schema even if a provider default granted something.
  `DO $$
   DECLARE api_role text;
   BEGIN
     FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
       IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
         EXECUTE format('REVOKE ALL ON SCHEMA wms FROM %I', api_role);
         EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA wms FROM %I', api_role);
         EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA wms FROM %I', api_role);
       END IF;
     END LOOP;
   END $$`,
];

const DOWN = [
  `DROP TABLE wms.audit_events`,
  `DROP TABLE wms.operations`,
  `DROP FUNCTION wms.reject_history_mutation()`,
  `DROP TABLE wms.warehouse_memberships`,
  `DROP TABLE wms.user_sessions`,
  `DROP TABLE wms.users`,
  `DROP TABLE wms.warehouses`,
  `REVOKE USAGE ON SCHEMA wms FROM wms_runtime`,
];

export class FoundationSchema1797120000000 implements MigrationInterface {
  name = 'FoundationSchema1797120000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const statement of UP) await queryRunner.query(statement);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const statement of DOWN) await queryRunner.query(statement);
  }
}
