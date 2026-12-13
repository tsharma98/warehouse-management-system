import { runMigrations } from '../../src/db/migrate.js';
import { createTestDataSource } from './database.js';
import { loadRootEnv } from './env.js';

/** Brings the isolated test database to the latest schema before any integration file runs. */
export default async function setup(): Promise<void> {
  loadRootEnv();
  const owner = createTestDataSource('migrator');
  await owner.initialize();
  try {
    await runMigrations(owner);
  } finally {
    await owner.destroy();
  }
}
