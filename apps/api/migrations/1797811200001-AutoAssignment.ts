import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AutoAssignment1797811200001 implements MigrationInterface {
  name = 'AutoAssignment1797811200001';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE wms.warehouses
      ADD assignment_mode text NOT NULL DEFAULT 'MANUAL' CHECK (assignment_mode IN ('MANUAL', 'AUTOMATIC')),
      ADD assignment_version integer NOT NULL DEFAULT 1 CHECK (assignment_version > 0)`);
    await q.query(`ALTER TABLE wms.warehouse_memberships
      ADD auto_assignment_available boolean NOT NULL DEFAULT false,
      ADD auto_assignment_version integer NOT NULL DEFAULT 1 CHECK (auto_assignment_version > 0)`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE wms.warehouse_memberships DROP COLUMN auto_assignment_available, DROP COLUMN auto_assignment_version');
    await q.query('ALTER TABLE wms.warehouses DROP COLUMN assignment_mode, DROP COLUMN assignment_version');
  }
}
