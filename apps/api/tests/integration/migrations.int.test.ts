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
      ['audit_events', 'migrations', 'operations', 'user_sessions', 'users', 'warehouse_memberships', 'warehouses'].map(
        (tablename) => ({ schemaname: 'wms', tablename }),
      ),
    );
  });

  it('grant the runtime role least privilege: no DELETE/TRUNCATE, history SELECT/INSERT only', async () => {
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
      migrations: '',
      operations: 'SELECT,INSERT',
      user_sessions: 'SELECT,INSERT,UPDATE',
      users: 'SELECT,INSERT,UPDATE',
      warehouse_memberships: 'SELECT,INSERT,UPDATE',
      warehouses: 'SELECT,INSERT,UPDATE',
    });
  });

  it('keep schema wms private: owned by the migrator, no PUBLIC grants, no runtime DDL', async () => {
    const [row] = await owner.query<Record<string, unknown>[]>(
      `SELECT (SELECT nspowner::regrole::text FROM pg_namespace WHERE nspname = 'wms') AS owner,
              has_schema_privilege('wms_runtime', 'wms', 'USAGE') AS runtime_usage,
              has_schema_privilege('wms_runtime', 'wms', 'CREATE') AS runtime_create,
              (SELECT count(*)::int FROM pg_namespace n, aclexplode(n.nspacl) a
                WHERE n.nspname = 'wms' AND a.grantee = 0) AS public_grants`,
    );
    expect(row).toEqual({ owner: 'wms_migrator', runtime_usage: true, runtime_create: false, public_grants: 0 });
  });
});
