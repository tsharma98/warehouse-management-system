import { createDataSource } from '../src/db/data-source.js';
import { runMigrations } from '../src/db/migrate.js';
import { describeError, logger } from '../src/logger.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Empties and re-migrates the disposable demo database. Refuses anything that is not a local
 * database whose name ends in `_demo`, so it can never touch development, test or hosted data.
 * Not part of the production build.
 */
async function main(): Promise<void> {
  const value = process.env.DEMO_MIGRATION_DATABASE_URL;
  if (!value) throw new Error('DEMO_MIGRATION_DATABASE_URL is required (see .env.example).');
  const url = new URL(value);
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!database.endsWith('_demo')) throw new Error(`Refusing to reset "${database}": the database name must end in _demo.`);
  if (!LOCAL_HOSTS.has(url.hostname)) throw new Error(`Refusing to reset a database on "${url.hostname}": only local databases are allowed.`);

  const owner = createDataSource({ url: value, ssl: false, poolMax: 2 }, 'wms-demo-reset');
  await owner.initialize();
  try {
    await owner.query('DROP SCHEMA IF EXISTS wms CASCADE');
    const applied = await runMigrations(owner);
    logger.info('demo database reset', { database, migrations: applied.length });
  } finally {
    await owner.destroy();
  }
}

main().catch((error: unknown) => {
  logger.error('demo reset failed', describeError(error));
  process.exitCode = 1;
});
