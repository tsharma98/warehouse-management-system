import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * INBOUND: inbound expectations and their lines, plus the inbound extension points of INV-CORE
 * (docs/INV_CORE_CONTRACTS.md §9; ARCHITECTURE §2–§3):
 * - `inbound_orders` (expected date, receiving location, explicit close) and `inbound_lines`
 *   (expected, received, closed short; received + closed_short ≤ expected). Receipt progress is
 *   derived from these counters; only CLOSED is stored.
 * - The FK `lots (inbound_line_id, warehouse_id)`: a receipt layer names the line it was received on.
 * - `tasks.inbound_line_id` with its FK and the per-type shape of the inbound task types. RECEIPT
 *   is fully constrained (one per line, destination = receiving location, no source). QC and
 *   PUTAWAY get the constraints that do not conflict with INV-CORE's test fixtures; their full
 *   shape (source and destination) is enforced by the commands and the inbound oracle checks.
 * - `exceptions.inbound_order_id`: the delivery an unexpected-goods report belongs to.
 *
 * Line identity, SKU and expected quantity are immutable, the received and closed-short counters
 * never decrease, and a closed order stays closed (trigger). Runtime grants: SELECT, INSERT,
 * UPDATE on the two new tables; no DELETE anywhere.
 */

const UP = [
  `CREATE TABLE wms.inbound_orders (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     warehouse_id uuid NOT NULL REFERENCES wms.warehouses (id),
     code text NOT NULL,
     expected_date date NOT NULL,
     receiving_location_id uuid NOT NULL,
     closed_at timestamptz,
     closed_by_user_id uuid REFERENCES wms.users (id),
     version integer NOT NULL DEFAULT 1,
     created_at timestamptz NOT NULL,
     updated_at timestamptz NOT NULL,
     CONSTRAINT inbound_orders_location_fk FOREIGN KEY (receiving_location_id, warehouse_id)
       REFERENCES wms.locations (id, warehouse_id),
     CONSTRAINT inbound_orders_id_warehouse_uq UNIQUE (id, warehouse_id),
     CONSTRAINT inbound_orders_code_uq UNIQUE (warehouse_id, code),
     CONSTRAINT inbound_orders_code_ck CHECK (code ~ '^[A-Z0-9][A-Z0-9._/-]{0,63}$'),
     CONSTRAINT inbound_orders_closed_ck CHECK ((closed_at IS NULL) = (closed_by_user_id IS NULL)),
     CONSTRAINT inbound_orders_version_ck CHECK (version >= 1)
   )`,
  `CREATE INDEX inbound_orders_open_idx ON wms.inbound_orders (warehouse_id, expected_date) WHERE closed_at IS NULL`,

  `CREATE TABLE wms.inbound_lines (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     warehouse_id uuid NOT NULL,
     inbound_order_id uuid NOT NULL,
     line_no integer NOT NULL,
     sku_id uuid NOT NULL,
     expected integer NOT NULL,
     received integer NOT NULL DEFAULT 0,
     closed_short integer NOT NULL DEFAULT 0,
     version integer NOT NULL DEFAULT 1,
     created_at timestamptz NOT NULL,
     updated_at timestamptz NOT NULL,
     CONSTRAINT inbound_lines_order_fk FOREIGN KEY (inbound_order_id, warehouse_id)
       REFERENCES wms.inbound_orders (id, warehouse_id),
     CONSTRAINT inbound_lines_sku_fk FOREIGN KEY (sku_id, warehouse_id) REFERENCES wms.skus (id, warehouse_id),
     CONSTRAINT inbound_lines_id_warehouse_uq UNIQUE (id, warehouse_id),
     CONSTRAINT inbound_lines_sku_uq UNIQUE (inbound_order_id, sku_id),
     CONSTRAINT inbound_lines_line_no_uq UNIQUE (inbound_order_id, line_no),
     CONSTRAINT inbound_lines_line_no_ck CHECK (line_no >= 1),
     CONSTRAINT inbound_lines_quantities_ck CHECK (
       expected > 0 AND received >= 0 AND closed_short >= 0 AND received + closed_short <= expected),
     CONSTRAINT inbound_lines_version_ck CHECK (version >= 1)
   )`,
  `CREATE INDEX inbound_lines_sku_idx ON wms.inbound_lines (sku_id)`,

  `CREATE FUNCTION wms.guard_inbound() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     IF TG_OP = 'DELETE' THEN
       RAISE EXCEPTION '% rows are retained: DELETE is not permitted', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
     END IF;
     IF TG_TABLE_NAME = 'inbound_orders' THEN
       IF (NEW.id, NEW.warehouse_id, NEW.code, NEW.receiving_location_id, NEW.created_at)
            IS DISTINCT FROM (OLD.id, OLD.warehouse_id, OLD.code, OLD.receiving_location_id, OLD.created_at)
          OR (OLD.closed_at IS NOT NULL AND (NEW.closed_at, NEW.closed_by_user_id) IS DISTINCT FROM (OLD.closed_at, OLD.closed_by_user_id)) THEN
         RAISE EXCEPTION 'inbound order identity is immutable and a closed order stays closed' USING ERRCODE = 'restrict_violation';
       END IF;
     ELSIF (NEW.id, NEW.warehouse_id, NEW.inbound_order_id, NEW.line_no, NEW.sku_id, NEW.expected, NEW.created_at)
             IS DISTINCT FROM (OLD.id, OLD.warehouse_id, OLD.inbound_order_id, OLD.line_no, OLD.sku_id, OLD.expected, OLD.created_at)
           OR NEW.received < OLD.received OR NEW.closed_short < OLD.closed_short THEN
       RAISE EXCEPTION 'inbound line identity and expected quantity are immutable; counters never decrease'
         USING ERRCODE = 'restrict_violation';
     END IF;
     RETURN NEW;
   END $$`,
  `CREATE TRIGGER inbound_orders_guard BEFORE UPDATE OR DELETE ON wms.inbound_orders
     FOR EACH ROW EXECUTE FUNCTION wms.guard_inbound()`,
  `CREATE TRIGGER inbound_lines_guard BEFORE UPDATE OR DELETE ON wms.inbound_lines
     FOR EACH ROW EXECUTE FUNCTION wms.guard_inbound()`,
  `REVOKE ALL ON FUNCTION wms.guard_inbound() FROM PUBLIC`,

  // ---------------------------------------------------------------- INV-CORE extension points
  `ALTER TABLE wms.lots ADD CONSTRAINT lots_inbound_line_fk
     FOREIGN KEY (inbound_line_id, warehouse_id) REFERENCES wms.inbound_lines (id, warehouse_id)`,
  `CREATE INDEX lots_inbound_line_idx ON wms.lots (inbound_line_id) WHERE inbound_line_id IS NOT NULL`,

  `ALTER TABLE wms.tasks ADD COLUMN inbound_line_id uuid`,
  `ALTER TABLE wms.tasks ADD CONSTRAINT tasks_inbound_line_fk
     FOREIGN KEY (inbound_line_id, warehouse_id) REFERENCES wms.inbound_lines (id, warehouse_id)`,
  `ALTER TABLE wms.tasks ADD CONSTRAINT tasks_inbound_shape_ck CHECK (CASE type
     WHEN 'RECEIPT' THEN inbound_line_id IS NOT NULL AND sku_id IS NOT NULL AND destination_location_id IS NOT NULL
                         AND source_balance_id IS NULL AND lot_id IS NULL AND commitment_id IS NULL AND exception_id IS NULL
     WHEN 'QC' THEN source_balance_id IS NOT NULL AND destination_location_id IS NULL
                    AND inbound_line_id IS NULL AND commitment_id IS NULL
     WHEN 'PUTAWAY' THEN inbound_line_id IS NULL AND commitment_id IS NULL
     ELSE inbound_line_id IS NULL
   END)`,
  // One receipt task per line: its counters mirror the line's.
  `CREATE UNIQUE INDEX tasks_receipt_line_uq ON wms.tasks (inbound_line_id) WHERE type = 'RECEIPT'`,

  `ALTER TABLE wms.exceptions ADD COLUMN inbound_order_id uuid`,
  `ALTER TABLE wms.exceptions ADD CONSTRAINT exceptions_inbound_order_fk
     FOREIGN KEY (inbound_order_id, warehouse_id) REFERENCES wms.inbound_orders (id, warehouse_id)`,
  `CREATE INDEX exceptions_inbound_order_idx ON wms.exceptions (inbound_order_id) WHERE inbound_order_id IS NOT NULL`,

  // ---------------------------------------------------------------- runtime grants
  `GRANT SELECT, INSERT, UPDATE ON wms.inbound_orders, wms.inbound_lines TO wms_runtime`,
  `DO $$
   DECLARE api_role text;
   BEGIN
     FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
       IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
         EXECUTE format('REVOKE ALL ON wms.inbound_orders, wms.inbound_lines FROM %I', api_role);
         EXECUTE format('REVOKE ALL ON FUNCTION wms.guard_inbound() FROM %I', api_role);
       END IF;
     END LOOP;
   END $$`,
];

const DOWN = [
  `DROP INDEX wms.exceptions_inbound_order_idx`,
  `ALTER TABLE wms.exceptions DROP CONSTRAINT exceptions_inbound_order_fk`,
  `ALTER TABLE wms.exceptions DROP COLUMN inbound_order_id`,
  `DROP INDEX wms.tasks_receipt_line_uq`,
  `ALTER TABLE wms.tasks DROP CONSTRAINT tasks_inbound_shape_ck`,
  `ALTER TABLE wms.tasks DROP CONSTRAINT tasks_inbound_line_fk`,
  `ALTER TABLE wms.tasks DROP COLUMN inbound_line_id`,
  `DROP INDEX wms.lots_inbound_line_idx`,
  `ALTER TABLE wms.lots DROP CONSTRAINT lots_inbound_line_fk`,
  `DROP TABLE wms.inbound_lines`,
  `DROP TABLE wms.inbound_orders`,
  `DROP FUNCTION wms.guard_inbound()`,
];

export class Inbound1797379200000 implements MigrationInterface {
  name = 'Inbound1797379200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const statement of UP) await queryRunner.query(statement);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const statement of DOWN) await queryRunner.query(statement);
  }
}

/** Tables created by this migration (used by tests that enumerate the schema). */
export const INBOUND_TABLES = ['inbound_orders', 'inbound_lines'];
