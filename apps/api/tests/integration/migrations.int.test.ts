import { hashPassword } from '../../src/modules/auth/passwords.js';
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
        'inbound_lines',
        'inbound_orders',
        'inventory_balances',
        'inventory_movements',
        'locations',
        'lots',
        'migrations',
        'operations',
        'order_lines',
        'orders',
        'package_contents',
        'packages',
        'replenishment_policies',
        'sku_identifiers',
        'skus',
        'synthetic_demand',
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

  it('automatic assignment upgrade preserves manual mode and availability defaults for existing members', async () => {
    expect(await revertThrough('AutoAssignment1797811200001')).toEqual(namesFrom('AutoAssignment1797811200001').reverse());
    try {
      const [warehouse] = await owner.query<{ id: string }[]>("INSERT INTO wms.warehouses(code,name,timezone) VALUES('AUTO-UPGRADE','Existing warehouse','UTC') RETURNING id");
      const [user] = await owner.query<{ id: string }[]>("INSERT INTO wms.users(username,display_name,password_hash) VALUES('auto-upgrade','Existing member',$1) RETURNING id", [await hashPassword('synthetic-upgrade-password')]);
      await owner.query("INSERT INTO wms.warehouse_memberships(warehouse_id,user_id,role) VALUES($1,$2,'WORKER')", [warehouse!.id, user!.id]);
      expect(await runMigrations(owner)).toEqual(namesFrom('AutoAssignment1797811200001'));
      expect(await owner.query('SELECT assignment_mode,assignment_version FROM wms.warehouses WHERE id=$1', [warehouse!.id])).toEqual([{ assignment_mode: 'MANUAL', assignment_version: 1 }]);
      expect(await owner.query('SELECT auto_assignment_available,auto_assignment_version FROM wms.warehouse_memberships WHERE user_id=$1', [user!.id])).toEqual([{ auto_assignment_available: false, auto_assignment_version: 1 }]);
      await owner.query('DELETE FROM wms.warehouse_memberships WHERE user_id=$1', [user!.id]);
      await owner.query('DELETE FROM wms.users WHERE id=$1', [user!.id]);
      await owner.query('DELETE FROM wms.warehouses WHERE id=$1', [warehouse!.id]);
    } finally { await runMigrations(owner); }
  });

  /**
   * Undoes migrations, newest first, through the named one, and returns the names undone. Later
   * slices add migrations after INV-CORE, so revert tests name their target instead of assuming
   * it is the last migration applied.
   */
  async function revertThrough(name: string): Promise<string[]> {
    const reverted: string[] = [];
    for (;;) {
      const [last] = await owner.query<{ name: string }[]>(`SELECT name FROM wms.migrations ORDER BY timestamp DESC, id DESC LIMIT 1`);
      if (!last) throw new Error(`${name} is not applied`);
      await owner.undoLastMigration({ transaction: 'all' });
      reverted.push(last.name);
      if (last.name === name) return reverted;
    }
  }
  /** The migration names from `name` onwards, in apply order. */
  const namesFrom = (name: string) => {
    const names = MIGRATIONS.map((Migration) => new Migration().name);
    return names.slice(names.indexOf(name));
  };

  it('revert the inventory core cleanly, keep foundation data, and re-apply it', async () => {
    await owner.query(`INSERT INTO wms.warehouses (code, name, timezone) VALUES ('UPGRADE', 'Existing warehouse', 'UTC')`);
    expect(await revertThrough('InventoryCore1797292800000')).toEqual(namesFrom('InventoryCore1797292800000').reverse());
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

    expect(await runMigrations(owner)).toEqual(namesFrom('InventoryCore1797292800000'));
    expect(await owner.query(`SELECT code FROM wms.warehouses WHERE code = 'UPGRADE'`)).toEqual([{ code: 'UPGRADE' }]);
    await owner.query(`DELETE FROM wms.warehouses WHERE code = 'UPGRADE'`);
  });

  it('revert inbound cleanly (tables, guard, task/exception columns), keep inventory data, and re-apply it', async () => {
    await owner.query(`INSERT INTO wms.warehouses (code, name, timezone) VALUES ('UPGRADE', 'Existing warehouse', 'UTC')`);
    expect(await revertThrough('Inbound1797379200000')).toEqual(namesFrom('Inbound1797379200000').reverse());
    const [left] = await owner.query<{ tables: number; columns: number; functions: number }[]>(
      `SELECT (SELECT count(*)::int FROM pg_tables WHERE schemaname = 'wms' AND tablename IN ('inbound_orders', 'inbound_lines')) AS tables,
              (SELECT count(*)::int FROM information_schema.columns
                WHERE table_schema = 'wms' AND column_name IN ('inbound_line_id', 'inbound_order_id')
                  AND table_name IN ('tasks', 'exceptions')) AS columns,
              (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'wms'::regnamespace AND proname = 'guard_inbound') AS functions`,
    );
    expect(left).toEqual({ tables: 0, columns: 0, functions: 0 });
    // lots.inbound_line_id belongs to INV-CORE and stays (its foreign key is the inbound addition).
    expect(await owner.query(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'wms' AND table_name = 'lots' AND column_name = 'inbound_line_id'`)).toHaveLength(1);

    expect(await runMigrations(owner)).toEqual(namesFrom('Inbound1797379200000'));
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
      // Inbound rows are never deleted; a trigger guards identity and monotonic counters.
      inbound_lines: 'SELECT,INSERT,UPDATE',
      inbound_orders: 'SELECT,INSERT,UPDATE',
      // Balances change only through ledger movements (D-034): the runtime cannot UPDATE them.
      inventory_balances: 'SELECT,INSERT',
      inventory_movements: 'SELECT,INSERT',
      locations: 'SELECT,INSERT,UPDATE',
      lots: 'SELECT,INSERT',
      migrations: '',
      operations: 'SELECT,INSERT',
      orders: 'SELECT,INSERT,UPDATE',
      order_lines: 'SELECT,INSERT,UPDATE',
      package_contents: 'SELECT,INSERT',
      packages: 'SELECT,INSERT,UPDATE',
      replenishment_policies: 'SELECT,INSERT,UPDATE',
      sku_identifiers: 'SELECT,INSERT,UPDATE',
      skus: 'SELECT,INSERT,UPDATE',
      synthetic_demand: 'SELECT,INSERT',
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
