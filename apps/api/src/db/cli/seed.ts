import { ConfigError, loadDatabaseConfig } from '../../config.js';
import { describeError, logger } from '../../logger.js';
import { createDataSource } from '../data-source.js';
import { seedDemoData } from '../seed.js';
import { seedInputFromEnv } from '../seed-input.js';

/**
 * `pnpm db:seed`: synthetic demo warehouse and users from SEED_* variables, written with the
 * least-privilege runtime role (DATABASE_URL). Passwords must come from the environment.
 */
async function main(): Promise<void> {
  const input = seedInputFromEnv(process.env);
  const dataSource = createDataSource(loadDatabaseConfig(process.env, 'DATABASE_URL'), 'wms-seed');
  await dataSource.initialize();
  try {
    const result = await seedDemoData(dataSource, input);
    logger.info('demo data seeded', {
      warehouseCode: input.warehouse.code,
      users: result.users.map(({ username, role }) => ({ username, role })),
    });
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) logger.error(error.message);
  else logger.error('seed failed', describeError(error));
  process.exitCode = 1;
});
