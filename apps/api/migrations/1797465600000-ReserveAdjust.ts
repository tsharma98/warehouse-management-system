import type { MigrationInterface, QueryRunner } from 'typeorm';
export class ReserveAdjust1797465600000 implements MigrationInterface {
    name = 'ReserveAdjust1797465600000';
    async up(q: QueryRunner): Promise<void> {
        await q.query(`CREATE TABLE wms.orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), warehouse_id uuid NOT NULL REFERENCES wms.warehouses(id),
      code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9._-]{0,63}$'),
      lifecycle text NOT NULL DEFAULT 'OPEN' CHECK(lifecycle IN ('OPEN','RESERVED','RELEASED','CANCELLING','CANCELLED','DISPATCHED')),
      demand_date date NOT NULL, reserve_failed_reason text, cancel_requested_at timestamptz,
      version integer NOT NULL DEFAULT 1 CHECK(version>0), created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
      UNIQUE(id,warehouse_id), UNIQUE(warehouse_id,code))`);
        await q.query(`CREATE TABLE wms.order_lines (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), warehouse_id uuid NOT NULL, order_id uuid NOT NULL,
      position integer NOT NULL DEFAULT 0 CHECK(position>=0), sku_id uuid NOT NULL, requested integer NOT NULL CHECK(requested>0), active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL,
      UNIQUE(id,warehouse_id), FOREIGN KEY(order_id,warehouse_id) REFERENCES wms.orders(id,warehouse_id),
      FOREIGN KEY(sku_id,warehouse_id) REFERENCES wms.skus(id,warehouse_id))`);
        await q.query(`CREATE INDEX order_lines_order_idx ON wms.order_lines(order_id)`);
        await q.query(`CREATE INDEX orders_demand_idx ON wms.orders(warehouse_id,demand_date)`);
        await q.query(`ALTER TABLE wms.commitments ADD CONSTRAINT commitments_order_line_fk FOREIGN KEY(order_line_id,warehouse_id) REFERENCES wms.order_lines(id,warehouse_id)`);
        await q.query(`CREATE FUNCTION wms.check_order_commitments() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE item record;
    BEGIN
      FOR item IN SELECT l.id,l.requested,l.sku_id,l.active,o.lifecycle,
        coalesce(sum(c.s::bigint+c.f+c.d+c.h),0) AS outstanding,
        bool_or(lt.sku_id IS DISTINCT FROM l.sku_id) FILTER(WHERE c.id IS NOT NULL) AS wrong_sku
        FROM wms.order_lines l JOIN wms.orders o ON o.id=l.order_id
        LEFT JOIN wms.commitments c ON c.order_line_id=l.id LEFT JOIN wms.lots lt ON lt.id=c.lot_id
        WHERE l.warehouse_id=NEW.warehouse_id GROUP BY l.id,o.lifecycle
      LOOP
        IF item.wrong_sku OR item.outstanding>item.requested
          OR (NOT item.active AND item.outstanding<>0)
          OR (item.active AND item.lifecycle IN ('RESERVED','RELEASED') AND item.outstanding<>item.requested)
          OR (item.lifecycle='OPEN' AND item.outstanding<>0)
        THEN RAISE EXCEPTION 'Order line commitment equation violated: %',item.id USING ERRCODE='check_violation'; END IF;
      END LOOP;
      RETURN NULL;
    END $$`);
        for (const table of ['orders', 'order_lines', 'commitments'])
            await q.query(`CREATE CONSTRAINT TRIGGER ${table}_order_equation AFTER INSERT OR UPDATE ON wms.${table} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION wms.check_order_commitments()`);
        await q.query(`REVOKE ALL ON FUNCTION wms.check_order_commitments() FROM PUBLIC`);
        await q.query(`GRANT SELECT,INSERT,UPDATE ON wms.orders,wms.order_lines TO wms_runtime`);
        // Provider defaults may grant API roles privileges on newly created objects.
        await q.query(`DO $$ DECLARE api_role text; BEGIN
      FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
        IF EXISTS(SELECT FROM pg_roles WHERE rolname=api_role) THEN
          EXECUTE format('REVOKE ALL ON wms.orders,wms.order_lines FROM %I',api_role);
          EXECUTE format('REVOKE ALL ON FUNCTION wms.check_order_commitments() FROM %I',api_role);
        END IF;
      END LOOP;
    END $$`);
    }
    async down(q: QueryRunner): Promise<void> {
        for (const table of ['orders', 'order_lines', 'commitments'])
            await q.query(`DROP TRIGGER ${table}_order_equation ON wms.${table}`);
        await q.query('DROP FUNCTION wms.check_order_commitments()');
        await q.query('ALTER TABLE wms.commitments DROP CONSTRAINT commitments_order_line_fk');
        await q.query('DROP TABLE wms.order_lines');
        await q.query('DROP TABLE wms.orders');
    }
}
