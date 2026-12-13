import { ConfigError, loadDatabaseConfig } from '../../config.js';
import { describeError, logger } from '../../logger.js';
import { createDataSource } from '../data-source.js';
import { runMigrations } from '../migrate.js';

/** `pnpm db:migrate`: applies pending migrations as the migration owner (MIGRATION_DATABASE_URL). */
async function main(): Promise<void> {
  const dataSource = createDataSource(loadDatabaseConfig(process.env, 'MIGRATION_DATABASE_URL'), 'wms-migrate');
  await dataSource.initialize();
  try {
    const applied = await runMigrations(dataSource);
    logger.info(applied.length > 0 ? 'migrations applied' : 'no pending migrations', { applied });
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) logger.error(error.message);
  else logger.error('migration failed', describeError(error));
  process.exitCode = 1;
});
