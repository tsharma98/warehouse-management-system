import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * WF-03: worker skills, permitted zones and equipment authorizations on the existing membership,
 * and equipment requirements on zones. Additive only: NULL skills/zones keep every existing member
 * unrestricted, and no zone requires equipment until a manager configures it.
 */
export class WorkerSkills1797984000000 implements MigrationInterface {
  name = 'WorkerSkills1797984000000';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE wms.warehouse_memberships
      ADD skills text[] NULL
        CONSTRAINT memberships_skills_ck CHECK (skills <@ ARRAY['RECEIVING','QUALITY_CONTROL','PUTAWAY','PICKING','PACKING','DISPATCH','REPLENISHMENT']::text[]),
      ADD zone_ids uuid[] NULL,
      ADD equipment text[] NOT NULL DEFAULT '{}'
        CONSTRAINT memberships_equipment_ck CHECK (equipment <@ ARRAY['FORKLIFT','REACH_TRUCK']::text[])`);
    await q.query(`ALTER TABLE wms.zones
      ADD required_equipment text[] NOT NULL DEFAULT '{}'
        CONSTRAINT zones_required_equipment_ck CHECK (required_equipment <@ ARRAY['FORKLIFT','REACH_TRUCK']::text[])`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE wms.zones DROP COLUMN required_equipment');
    await q.query('ALTER TABLE wms.warehouse_memberships DROP COLUMN skills, DROP COLUMN zone_ids, DROP COLUMN equipment');
  }
}
