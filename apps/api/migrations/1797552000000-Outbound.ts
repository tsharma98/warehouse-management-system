import type { MigrationInterface, QueryRunner } from 'typeorm';
export class Outbound1797552000000 implements MigrationInterface {
    name = 'Outbound1797552000000';
    async up(q: QueryRunner): Promise<void> {
        for (const sql of [
            `ALTER TABLE wms.orders ADD COLUMN packing_location_id uuid, ADD CONSTRAINT orders_packing_fk FOREIGN KEY(packing_location_id,warehouse_id) REFERENCES wms.locations(id,warehouse_id)`,
            `ALTER TABLE wms.tasks ADD COLUMN order_id uuid, ADD CONSTRAINT tasks_order_fk FOREIGN KEY(order_id,warehouse_id) REFERENCES wms.orders(id,warehouse_id)`,
            `ALTER TABLE wms.exceptions ADD COLUMN order_id uuid, ADD CONSTRAINT exceptions_order_fk FOREIGN KEY(order_id,warehouse_id) REFERENCES wms.orders(id,warehouse_id)`,
            `CREATE INDEX tasks_order_idx ON wms.tasks(order_id)`,
            `CREATE INDEX exceptions_order_idx ON wms.exceptions(order_id)`,
            `CREATE TABLE wms.packages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),warehouse_id uuid NOT NULL,order_id uuid NOT NULL,
    code text NOT NULL,status text NOT NULL DEFAULT 'REPACK_REQUIRED' CHECK(status IN ('REPACK_REQUIRED','PACKED','STAGED','DISPATCHED','VOID')),
    pack_seq integer NOT NULL DEFAULT 0 CHECK(pack_seq>=0), staging_location_id uuid, shipment_ref text, dispatched_at timestamptz,
    created_at timestamptz NOT NULL,updated_at timestamptz NOT NULL,UNIQUE(id,warehouse_id),UNIQUE(order_id),UNIQUE(warehouse_id,code),UNIQUE(warehouse_id,shipment_ref),
    FOREIGN KEY(order_id,warehouse_id) REFERENCES wms.orders(id,warehouse_id),FOREIGN KEY(staging_location_id,warehouse_id) REFERENCES wms.locations(id,warehouse_id),
    CHECK((status='DISPATCHED')=(shipment_ref IS NOT NULL AND dispatched_at IS NOT NULL)),CHECK((shipment_ref IS NULL)=(dispatched_at IS NULL)),CHECK(status NOT IN ('PACKED','STAGED','DISPATCHED') OR pack_seq>0))`,
            `CREATE TABLE wms.package_contents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),warehouse_id uuid NOT NULL,package_id uuid NOT NULL,pack_seq integer NOT NULL CHECK(pack_seq>0),
    commitment_id uuid NOT NULL,lot_id uuid NOT NULL,quantity integer NOT NULL CHECK(quantity>0),operation_id uuid NOT NULL,created_at timestamptz NOT NULL,
    FOREIGN KEY(package_id,warehouse_id) REFERENCES wms.packages(id,warehouse_id),FOREIGN KEY(commitment_id,lot_id) REFERENCES wms.commitments(id,lot_id),
    FOREIGN KEY(lot_id,warehouse_id) REFERENCES wms.lots(id,warehouse_id),FOREIGN KEY(operation_id) REFERENCES wms.operations(id) DEFERRABLE INITIALLY DEFERRED,
    UNIQUE(package_id,pack_seq,commitment_id,lot_id))`,
            `CREATE FUNCTION wms.guard_package_content() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
     IF NOT EXISTS(SELECT FROM wms.packages p JOIN wms.order_lines l ON l.order_id=p.order_id JOIN wms.commitments c ON c.order_line_id=l.id
      JOIN wms.operations op ON op.id=NEW.operation_id WHERE p.id=NEW.package_id AND c.id=NEW.commitment_id AND c.lot_id=NEW.lot_id AND p.warehouse_id=NEW.warehouse_id AND op.warehouse_id=NEW.warehouse_id)
     THEN RAISE EXCEPTION 'Package content identity or operation does not match' USING ERRCODE='check_violation'; END IF; RETURN NULL; END $$`,
            `REVOKE ALL ON FUNCTION wms.guard_package_content() FROM PUBLIC`,
            `CREATE CONSTRAINT TRIGGER package_content_reference AFTER INSERT ON wms.package_contents DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION wms.guard_package_content()`,
            `CREATE TRIGGER package_contents_immutable BEFORE UPDATE OR DELETE ON wms.package_contents FOR EACH ROW EXECUTE FUNCTION wms.reject_history_mutation()`,
            `CREATE FUNCTION wms.invalidate_package() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,wms AS $$ BEGIN
     IF NEW.type NOT IN ('STAGE','DISPATCH') THEN
      UPDATE wms.packages SET status='REPACK_REQUIRED',updated_at=NEW.created_at WHERE status IN ('PACKED','STAGED') AND order_id IN
       (SELECT ol.order_id FROM wms.order_lines ol JOIN wms.commitments c ON c.order_line_id=ol.id JOIN wms.inventory_balances b ON b.commitment_id=c.id
        WHERE b.id IN (NEW.source_balance_id,NEW.destination_balance_id));
     END IF; RETURN NEW; END $$`,
            `REVOKE ALL ON FUNCTION wms.invalidate_package() FROM PUBLIC`,
            `CREATE TRIGGER inventory_package_invalidate AFTER INSERT ON wms.inventory_movements FOR EACH ROW EXECUTE FUNCTION wms.invalidate_package()`,
            `GRANT SELECT,INSERT,UPDATE ON wms.packages TO wms_runtime`,
            `GRANT SELECT,INSERT ON wms.package_contents TO wms_runtime`,
            `DO $$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
     EXECUTE format('REVOKE ALL ON wms.packages,wms.package_contents FROM %I',r); EXECUTE format('REVOKE ALL ON FUNCTION wms.invalidate_package(),wms.guard_package_content() FROM %I',r); END IF; END LOOP; END $$`,
        ])
            await q.query(sql);
    }
    async down(q: QueryRunner): Promise<void> {
        for (const sql of ['DROP TRIGGER inventory_package_invalidate ON wms.inventory_movements', 'DROP FUNCTION wms.invalidate_package()', 'DROP TABLE wms.package_contents', 'DROP FUNCTION wms.guard_package_content()', 'DROP TABLE wms.packages', 'ALTER TABLE wms.exceptions DROP COLUMN order_id', 'ALTER TABLE wms.tasks DROP COLUMN order_id', 'ALTER TABLE wms.orders DROP COLUMN packing_location_id'])
            await q.query(sql);
    }
}
