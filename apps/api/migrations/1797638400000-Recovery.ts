import type { MigrationInterface, QueryRunner } from 'typeorm';
export class Recovery1797638400000 implements MigrationInterface {
    name = 'Recovery1797638400000';
    async up(q: QueryRunner): Promise<void> {
        await q.query(`ALTER TABLE wms.tasks ADD COLUMN recovery_purpose text CHECK(recovery_purpose IN ('CANCEL','REPLACE','REPACK')),ADD COLUMN recovery_condition text CHECK(recovery_condition IN ('ACCEPTED','RESTRICTED','DAMAGED','REJECTED'))`);
        await q.query(`ALTER TABLE wms.tasks ADD CONSTRAINT tasks_outbound_shape_ck CHECK (
   CASE WHEN type='PICK' THEN order_id IS NOT NULL AND source_balance_id IS NOT NULL AND destination_location_id IS NOT NULL
   WHEN type='RECOVERY' THEN order_id IS NOT NULL AND source_balance_id IS NOT NULL AND destination_location_id IS NOT NULL AND commitment_id IS NOT NULL AND recovery_purpose IS NOT NULL AND recovery_condition IS NOT NULL
   WHEN type='STAGE' THEN order_id IS NOT NULL AND source_balance_id IS NOT NULL AND destination_location_id IS NOT NULL AND commitment_id IS NOT NULL
   WHEN type IN ('PACK','DISPATCH') THEN order_id IS NOT NULL AND sku_id IS NULL AND source_balance_id IS NULL AND destination_location_id IS NULL AND planned=1
   ELSE order_id IS NULL END)`);
        await q.query(`CREATE FUNCTION wms.guard_outbound_task() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
   IF NEW.commitment_id IS NOT NULL AND NEW.order_id IS NOT NULL AND NOT EXISTS(
    SELECT FROM wms.commitments c JOIN wms.order_lines l ON l.id=c.order_line_id JOIN wms.lots lt ON lt.id=c.lot_id
    JOIN wms.inventory_balances b ON b.id=NEW.source_balance_id
    WHERE c.id=NEW.commitment_id AND l.order_id=NEW.order_id AND c.warehouse_id=NEW.warehouse_id AND c.lot_id=NEW.lot_id AND lt.sku_id=NEW.sku_id
    AND ((NEW.type='PICK' AND c.source_balance_id=b.id) OR (NEW.type IN ('STAGE','RECOVERY') AND b.commitment_id=c.id)))
   THEN RAISE EXCEPTION 'Outbound task references do not match' USING ERRCODE='check_violation'; END IF; RETURN NEW; END $$`);
        await q.query('REVOKE ALL ON FUNCTION wms.guard_outbound_task() FROM PUBLIC');
        await q.query('CREATE TRIGGER tasks_outbound_reference BEFORE INSERT OR UPDATE ON wms.tasks FOR EACH ROW EXECUTE FUNCTION wms.guard_outbound_task()');
        await q.query(`DO $$ DECLARE r text; BEGIN FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION wms.guard_outbound_task() FROM %I',r); END IF; END LOOP; END $$`);
    }
    async down(q: QueryRunner): Promise<void> {
        await q.query('DROP TRIGGER tasks_outbound_reference ON wms.tasks');
        await q.query('DROP FUNCTION wms.guard_outbound_task()');
        await q.query('ALTER TABLE wms.tasks DROP CONSTRAINT tasks_outbound_shape_ck,DROP COLUMN recovery_purpose,DROP COLUMN recovery_condition');
    }
}
