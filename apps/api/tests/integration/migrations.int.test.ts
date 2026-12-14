import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS } from '../../migrations/index.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createTestDataSource } from '../helpers/database.js';

describe('migrations', () => {
  let owner: DataSource;

  beforeAll(async () => {
    owner = createTestDataSource('migrator');
    await owner.initialize();
  });
  afterAll(async () => {
    await owner.destroy();
  });

  it('apply to an empty schema, and an immediate rerun is a no-op', async () => {
    await owner.query('DROP SCHEMA IF EXISTS wms CASCADE');

    const first = await runMigrations(owner);
    expect(first).toEqual(MIGRATIONS.map((Migration) => new Migration().name));
    expect(await runMigrations(owner)).toEqual([]);

    const tables = await owner.query<{ schemaname: string; tablename: string }[]>(
      `SELECT schemaname, tablename FROM pg_tables WHERE schemaname IN ('wms', 'public') ORDER BY tablename`,
    );
    expect(tables).toEqual(
      [
        'audit_events',
        'commitments',
        'exceptions',
        'inventory_balances',
        'inventory_movements',
        'locations',
        'lots',
        'migrations',
        'operations',
        'order_lines',
        'orders',
        'sku_identifiers',
        'skus',
        'tasks',
        'user_sessions',
        'users',
        'warehouse_memberships',
        'warehouses',
        'zones',
      ].map(
        (tablename) => ({ schemaname: 'wms', tablename }),
      ),
    );
  });

  it('revert the inventory core cleanly, keep foundation data, and re-apply it', async () => {
    await owner.query(`INSERT INTO wms.warehouses (code, name, timezone) VALUES ('UPGRADE', 'Existing warehouse', 'UTC')`);
    await owner.undoLastMigration({ transaction: 'all' });
    await owner.undoLastMigration({ transaction: 'all' });
    const [tables] = await owner.query<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'wms' AND tablename = ANY($1)`,
      [['zones', 'locations', 'skus', 'sku_identifiers', 'lots', 'inventory_balances', 'commitments', 'tasks', 'exceptions', 'inventory_movements']],
    );
    expect(tables?.n).toBe(0);
    const [functions] = await owner.query<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'wms' AND p.proname <> 'reject_history_mutation'`,
    );
    expect(functions?.n).toBe(0);

    expect(await runMigrations(owner)).toEqual(['InventoryCore1797292800000', 'ReserveAdjust1797465600000']);
    expect(await owner.query(`SELECT code FROM wms.warehouses WHERE code = 'UPGRADE'`)).toEqual([{ code: 'UPGRADE' }]);
    await owner.query(`DELETE FROM wms.warehouses WHERE code = 'UPGRADE'`);
  });

  it('grant the runtime role least privilege: no DELETE/TRUNCATE; history and balances SELECT/INSERT only', async () => {
    const rows = await owner.query<{ table_name: string; privileges: string }[]>(
      `SELECT c.relname AS table_name,
              concat_ws(',',
                CASE WHEN has_table_privilege('wms_runtime', c.oid, 'SELECT') THEN 'SELECT' END,
                CASE WHEN has_table_privilege('wms_runtime', c.oid, 'INSERT') THEN 'INSERT' END,
                CASE WHEN has_table_privilege('wms_runtime', c.oid, 'UPDATE') THEN 'UPDATE' END,
                CASE WHEN has_table_privilege('wms_runtime', c.oid, 'DELETE') THEN 'DELETE' END,
                CASE WHEN has_table_privilege('wms_runtime', c.oid, 'TRUNCATE') THEN 'TRUNCATE' END
              ) AS privileges
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'wms' AND c.relkind = 'r'
        ORDER BY c.relname`,
    );
    expect(Object.fromEntries(rows.map((row) => [row.table_name, row.privileges]))).toEqual({
      audit_events: 'SELECT,INSERT',
      commitments: 'SELECT,INSERT,UPDATE',
      exceptions: 'SELECT,INSERT,UPDATE',
      // Balances change only through ledger movements (D-034): the runtime cannot UPDATE them.
      inventory_balances: 'SELECT,INSERT',
      inventory_movements: 'SELECT,INSERT',
      locations: 'SELECT,INSERT,UPDATE',
      lots: 'SELECT,INSERT',
      migrations: '',
      operations: 'SELECT,INSERT',
      orders: 'SELECT,INSERT,UPDATE',
      order_lines: 'SELECT,INSERT,UPDATE',
      sku_identifiers: 'SELECT,INSERT,UPDATE',
      skus: 'SELECT,INSERT,UPDATE',
      tasks: 'SELECT,INSERT,UPDATE',
      user_sessions: 'SELECT,INSERT,UPDATE',
      users: 'SELECT,INSERT,UPDATE',
      warehouse_memberships: 'SELECT,INSERT,UPDATE',
      warehouses: 'SELECT,INSERT,UPDATE',
      zones: 'SELECT,INSERT,UPDATE',
    });
  });

  it('keep schema wms private: owned by the migrator, no PUBLIC grants, no runtime DDL', async () => {
    const [row] = await owner.query<Record<string, unknown>[]>(
      `SELECT (SELECT nspowner::regrole::text FROM pg_namespace WHERE nspname = 'wms') AS owner,
              has_schema_privilege('wms_runtime', 'wms', 'USAGE') AS runtime_usage,
              has_schema_privilege('wms_runtime', 'wms', 'CREATE') AS runtime_create,
              (SELECT count(*)::int FROM pg_namespace n, aclexplode(n.nspacl) a
                WHERE n.nspname = 'wms' AND a.grantee = 0) AS public_grants,
              -- Functions grant EXECUTE to PUBLIC by default unless the migration revokes it.
              (SELECT count(*)::int FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                WHERE p.pronamespace = 'wms'::regnamespace AND a.grantee = 0) AS public_function_grants`,
    );
    expect(row).toEqual({ owner: 'wms_migrator', runtime_usage: true, runtime_create: false, public_grants: 0, public_function_grants: 0 });
  });
});
