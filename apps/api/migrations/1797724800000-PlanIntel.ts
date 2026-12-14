import type { MigrationInterface, QueryRunner } from 'typeorm';
export class PlanIntel1797724800000 implements MigrationInterface {
    name = 'PlanIntel1797724800000';
    async up(q: QueryRunner): Promise<void> {
        await q.query(`ALTER TABLE wms.warehouses
      ADD planning_version integer NOT NULL DEFAULT 1 CHECK(planning_version>0),
      ADD lookback_days integer NOT NULL DEFAULT 7 CHECK(lookback_days BETWEEN 1 AND 365),
      ADD horizon_days integer NOT NULL DEFAULT 7 CHECK(horizon_days BETWEEN 1 AND 365),
      ADD uplift_pct numeric(18,4) NOT NULL DEFAULT 0 CHECK(uplift_pct>=0),
      ADD near_expiry_days integer NOT NULL DEFAULT 7 CHECK(near_expiry_days BETWEEN 1 AND 365),
      ADD history_start_date date,
      ADD synthetic_start_date date, ADD synthetic_end_date date, ADD synthetic_operation_id uuid REFERENCES wms.operations(id) DEFERRABLE INITIALLY DEFERRED,
      ADD productive_hours_per_day numeric(18,4) CHECK(productive_hours_per_day>0),
      ADD available_workers integer CHECK(available_workers>=0),
      ADD receiving_rate numeric(18,4) CHECK(receiving_rate>0),
      ADD putaway_rate numeric(18,4) CHECK(putaway_rate>0),
      ADD picking_rate numeric(18,4) CHECK(picking_rate>0),
      ADD packing_rate numeric(18,4) CHECK(packing_rate>0),
      ADD hourly_labour_cost numeric(18,4) CHECK(hourly_labour_cost>=0)`);
        await q.query(`CREATE TABLE wms.synthetic_demand (
      warehouse_id uuid NOT NULL REFERENCES wms.warehouses(id), operation_id uuid NOT NULL REFERENCES wms.operations(id) DEFERRABLE INITIALLY DEFERRED, demand_date date NOT NULL,
      sku_id uuid NOT NULL, order_key text NOT NULL CHECK(length(order_key) BETWEEN 1 AND 80),
      units integer NOT NULL CHECK(units>0),
      PRIMARY KEY(warehouse_id,operation_id,demand_date,sku_id,order_key),
      FOREIGN KEY(sku_id,warehouse_id) REFERENCES wms.skus(id,warehouse_id))`);
        await q.query('GRANT SELECT,INSERT ON wms.synthetic_demand TO wms_runtime');
        await q.query('CREATE TRIGGER synthetic_history_append_only BEFORE UPDATE OR DELETE ON wms.synthetic_demand FOR EACH ROW EXECUTE FUNCTION wms.reject_history_mutation()');
        await q.query(`REVOKE ALL ON wms.synthetic_demand FROM PUBLIC`);
        await q.query(`DO $$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON wms.synthetic_demand FROM %I',r); END IF;
      END LOOP; END $$`);
    }
    async down(q: QueryRunner): Promise<void> {
        await q.query('DROP TABLE wms.synthetic_demand');
        for (const c of ['planning_version', 'lookback_days', 'horizon_days', 'uplift_pct', 'near_expiry_days', 'history_start_date', 'synthetic_start_date', 'synthetic_end_date', 'synthetic_operation_id', 'productive_hours_per_day', 'available_workers', 'receiving_rate', 'putaway_rate', 'picking_rate', 'packing_rate', 'hourly_labour_cost'])
            await q.query(`ALTER TABLE wms.warehouses DROP COLUMN ${c}`);
    }
}
