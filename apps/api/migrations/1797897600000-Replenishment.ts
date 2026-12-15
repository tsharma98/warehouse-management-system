import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * REPLENISHMENT (experimental branch `claude/replenishment`, D-050–D-054): dedicated forward-picking
 * locations, product-location min/max policies and the REPLENISHMENT task and movement types.
 *
 * - `warehouses.picking_strategy` DIRECT (default, the assessment behaviour) or DEDICATED.
 * - `locations.forward_pick` marks a STORAGE location as a pick face; any other STORAGE location is
 *   reserve storage. Existing rows default to false, so nothing changes until a manager opts in.
 * - `replenishment_policies`: one policy per pick face (a STORAGE location holds one SKU), with
 *   0 <= min < max. Physical limits (capacity, weight, compatibility) are checked by the command.
 * - Tasks of type REPLENISHMENT move uncommitted ACCEPTED stock from a reserve balance to a pick face.
 *   They reuse the generic task columns (source balance, destination, lot, SKU) and so the existing
 *   claim arithmetic: an independent source claim and pending incoming at the destination.
 * - Movement type REPLENISHMENT is an internal move (both endpoints, same lot, conserves stock).
 *
 * Block 1797897600000 follows PlanIntel; Codex's parallel AutoAssignment uses 1797811200001.
 * Neither migration depends on the other.
 */
const TASK_TYPES_BEFORE = `'RECEIPT', 'QC', 'PUTAWAY', 'PICK', 'PACK', 'STAGE', 'DISPATCH', 'RECOVERY'`;
const MOVEMENT_TYPES_BEFORE = `'RECEIPT', 'ADJUSTMENT_GAIN', 'IDENTIFICATION', 'DISPATCH', 'ADJUSTMENT_LOSS', 'REMOVAL',
       'QC', 'PUTAWAY', 'PICK', 'STAGE', 'RECOVERY', 'RESTRICTION'`;

export class Replenishment1797897600000 implements MigrationInterface {
  name = 'Replenishment1797897600000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE wms.warehouses
      ADD picking_strategy text NOT NULL DEFAULT 'DIRECT' CONSTRAINT warehouses_picking_strategy_ck CHECK (picking_strategy IN ('DIRECT', 'DEDICATED')),
      ADD replenishment_version integer NOT NULL DEFAULT 1 CONSTRAINT warehouses_replenishment_version_ck CHECK (replenishment_version > 0)`);

    await q.query(`ALTER TABLE wms.locations
      ADD forward_pick boolean NOT NULL DEFAULT false,
      ADD CONSTRAINT locations_forward_pick_ck CHECK (NOT forward_pick OR type = 'STORAGE')`);

    await q.query(`CREATE TABLE wms.replenishment_policies (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      warehouse_id uuid NOT NULL REFERENCES wms.warehouses (id),
      sku_id uuid NOT NULL,
      location_id uuid NOT NULL,
      min_quantity integer NOT NULL,
      max_quantity integer NOT NULL,
      enabled boolean NOT NULL DEFAULT true,
      threshold_enabled boolean NOT NULL DEFAULT true,
      demand_enabled boolean NOT NULL DEFAULT true,
      version integer NOT NULL DEFAULT 1,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL,
      CONSTRAINT replenishment_policies_sku_fk FOREIGN KEY (sku_id, warehouse_id) REFERENCES wms.skus (id, warehouse_id),
      CONSTRAINT replenishment_policies_location_fk FOREIGN KEY (location_id, warehouse_id) REFERENCES wms.locations (id, warehouse_id),
      CONSTRAINT replenishment_policies_id_warehouse_uq UNIQUE (id, warehouse_id),
      CONSTRAINT replenishment_policies_location_uq UNIQUE (warehouse_id, location_id),
      CONSTRAINT replenishment_policies_min_ck CHECK (min_quantity >= 0),
      CONSTRAINT replenishment_policies_max_ck CHECK (max_quantity > 0),
      CONSTRAINT replenishment_policies_range_ck CHECK (min_quantity < max_quantity),
      CONSTRAINT replenishment_policies_version_ck CHECK (version >= 1)
    )`);
    await q.query(`CREATE INDEX replenishment_policies_sku_idx ON wms.replenishment_policies (warehouse_id, sku_id)`);
    await q.query(`GRANT SELECT, INSERT, UPDATE ON wms.replenishment_policies TO wms_runtime`);
    await q.query(`REVOKE ALL ON wms.replenishment_policies FROM PUBLIC`);
    await q.query(`DO $$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF EXISTS (SELECT FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON wms.replenishment_policies FROM %I', r); END IF;
      END LOOP; END $$`);

    await q.query(`ALTER TABLE wms.tasks DROP CONSTRAINT tasks_type_ck`);
    await q.query(`ALTER TABLE wms.tasks ADD CONSTRAINT tasks_type_ck CHECK (type IN (${TASK_TYPES_BEFORE}, 'REPLENISHMENT'))`);
    await q.query(`ALTER TABLE wms.tasks
      ADD replenishment_policy_id uuid,
      ADD replenishment_trigger text CONSTRAINT tasks_replenishment_trigger_ck CHECK (replenishment_trigger IN ('MIN_MAX', 'DEMAND', 'MIN_MAX_AND_DEMAND')),
      ADD replenishment_basis jsonb,
      ADD CONSTRAINT tasks_replenishment_policy_fk FOREIGN KEY (replenishment_policy_id, warehouse_id)
        REFERENCES wms.replenishment_policies (id, warehouse_id),
      ADD CONSTRAINT tasks_replenishment_shape_ck CHECK (CASE WHEN type = 'REPLENISHMENT'
        THEN source_balance_id IS NOT NULL AND destination_location_id IS NOT NULL AND lot_id IS NOT NULL AND sku_id IS NOT NULL
             AND commitment_id IS NULL AND replenishment_policy_id IS NOT NULL AND replenishment_trigger IS NOT NULL
             AND replenishment_basis IS NOT NULL
        ELSE replenishment_policy_id IS NULL AND replenishment_trigger IS NULL AND replenishment_basis IS NULL END)`);
    await q.query(`CREATE INDEX tasks_replenishment_policy_idx ON wms.tasks (replenishment_policy_id) WHERE replenishment_policy_id IS NOT NULL`);

    await q.query(`ALTER TABLE wms.inventory_movements DROP CONSTRAINT inventory_movements_type_ck`);
    await q.query(`ALTER TABLE wms.inventory_movements ADD CONSTRAINT inventory_movements_type_ck CHECK (type IN (${MOVEMENT_TYPES_BEFORE}, 'REPLENISHMENT'))`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE wms.inventory_movements DROP CONSTRAINT inventory_movements_type_ck`);
    await q.query(`ALTER TABLE wms.inventory_movements ADD CONSTRAINT inventory_movements_type_ck CHECK (type IN (${MOVEMENT_TYPES_BEFORE}))`);
    await q.query(`DROP INDEX wms.tasks_replenishment_policy_idx`);
    await q.query(`ALTER TABLE wms.tasks DROP CONSTRAINT tasks_replenishment_shape_ck, DROP CONSTRAINT tasks_replenishment_policy_fk,
      DROP COLUMN replenishment_basis, DROP COLUMN replenishment_trigger, DROP COLUMN replenishment_policy_id`);
    await q.query(`ALTER TABLE wms.tasks DROP CONSTRAINT tasks_type_ck`);
    await q.query(`ALTER TABLE wms.tasks ADD CONSTRAINT tasks_type_ck CHECK (type IN (${TASK_TYPES_BEFORE}))`);
    await q.query(`DROP TABLE wms.replenishment_policies`);
    await q.query(`ALTER TABLE wms.locations DROP CONSTRAINT locations_forward_pick_ck, DROP COLUMN forward_pick`);
    await q.query(`ALTER TABLE wms.warehouses DROP COLUMN replenishment_version, DROP COLUMN picking_strategy`);
  }
}
