import { runMigrations } from '../../src/db/migrate.js';
import { createTestDataSource } from './database.js';
import { loadRootEnv } from './env.js';

/**
 * Rebuilds the isolated test database's schema from empty before any integration file runs, so
 * every run applies the current migrations and no rows left by an earlier run (or an older
 * schema) can block a migration. `isolatedTestUrl` only allows local `*_test` databases.
 */
export default async function setup(): Promise<void> {
  loadRootEnv();
  const owner = createTestDataSource('migrator');
  await owner.initialize();
  try {
    await owner.query('DROP SCHEMA IF EXISTS wms CASCADE');
    await runMigrations(owner);
  } finally {
    await owner.destroy();
  }
}
