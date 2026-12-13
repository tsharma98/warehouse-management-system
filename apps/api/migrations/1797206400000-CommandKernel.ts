import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * FOUNDATION-002: constraints the transactional command kernel relies on.
 *
 * - `operations.outcome`: APPLIED, or a committed business HOLD that is always HTTP 200. Only
 *   committed outcomes are recorded, so the status is 200 or 201. FOUNDATION-001 never wrote an
 *   operation, so the NOT NULL column needs no backfill; a database holding hand-inserted rows
 *   fails here instead of receiving invented outcomes.
 * - Format checks on the replay comparison inputs (command, target, SHA-256 request hash), the
 *   reason and the audit labels.
 * - The audit → operation foreign key becomes DEFERRABLE INITIALLY DEFERRED. A command writes its
 *   history during execution and inserts its operation record last, in the same transaction, so
 *   that the append-only operation row is written once, with its result. The reference is still
 *   checked at commit.
 *
 * Runtime privileges do not change: SELECT/INSERT on history, and the UPDATE privilege on
 * warehouses and users that SELECT ... FOR UPDATE / FOR SHARE require.
 */
const UP = [
  `ALTER TABLE wms.operations
     ADD COLUMN outcome text NOT NULL,
     ADD CONSTRAINT operations_outcome_ck CHECK (outcome IN ('APPLIED', 'HELD')),
     DROP CONSTRAINT operations_http_status_ck,
     ADD CONSTRAINT operations_http_status_ck
       CHECK (http_status IN (200, 201) AND (outcome = 'APPLIED' OR http_status = 200)),
     ADD CONSTRAINT operations_command_ck
       CHECK (char_length(command) <= 64 AND command ~ '^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9-]*)+$'),
     ADD CONSTRAINT operations_target_ck CHECK (char_length(target) BETWEEN 1 AND 200),
     ADD CONSTRAINT operations_request_hash_ck CHECK (request_hash ~ '^[0-9a-f]{64}$'),
     ADD CONSTRAINT operations_reason_ck CHECK (reason IS NULL OR char_length(btrim(reason)) BETWEEN 1 AND 500)`,

  `ALTER TABLE wms.audit_events
     ADD CONSTRAINT audit_events_entity_type_ck CHECK (entity_type ~ '^[a-z][a-z0-9_-]{0,63}$'),
     ADD CONSTRAINT audit_events_action_ck CHECK (action ~ '^[a-z][a-z0-9_.-]{0,63}$')`,
  `ALTER TABLE wms.audit_events ALTER CONSTRAINT audit_events_operation_id_fkey DEFERRABLE INITIALLY DEFERRED`,
];

const DOWN = [
  `ALTER TABLE wms.audit_events ALTER CONSTRAINT audit_events_operation_id_fkey NOT DEFERRABLE`,
  `ALTER TABLE wms.audit_events
     DROP CONSTRAINT audit_events_action_ck,
     DROP CONSTRAINT audit_events_entity_type_ck`,
  `ALTER TABLE wms.operations
     DROP CONSTRAINT operations_reason_ck,
     DROP CONSTRAINT operations_request_hash_ck,
     DROP CONSTRAINT operations_target_ck,
     DROP CONSTRAINT operations_command_ck,
     DROP CONSTRAINT operations_http_status_ck,
     ADD CONSTRAINT operations_http_status_ck CHECK (http_status BETWEEN 100 AND 599),
     DROP CONSTRAINT operations_outcome_ck,
     DROP COLUMN outcome`,
];

export class CommandKernel1797206400000 implements MigrationInterface {
  name = 'CommandKernel1797206400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const statement of UP) await queryRunner.query(statement);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const statement of DOWN) await queryRunner.query(statement);
  }
}
