import { ConfigError, loadDatabaseConfig } from '../../config.js';
import { describeError, logger } from '../../logger.js';
import { createDataSource } from '../data-source.js';
import { MIN_SEED_PASSWORD_LENGTH, seedDemoData, type SeedInput } from '../seed.js';

/**
 * `pnpm db:seed`: synthetic demo warehouse and users from SEED_* variables, written with the
 * least-privilege runtime role (DATABASE_URL). Passwords must come from the environment.
 */
function seedInputFromEnv(env: NodeJS.ProcessEnv): SeedInput {
  const required = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) throw new ConfigError(`${name} is required (see .env.example).`);
    return value;
  };
  const passwords = { manager: required('SEED_MANAGER_PASSWORD'), worker: required('SEED_WORKER_PASSWORD') };
  for (const [name, value] of Object.entries(passwords)) {
    if (value.length < MIN_SEED_PASSWORD_LENGTH) {
      throw new ConfigError(`The ${name} seed password must have at least ${MIN_SEED_PASSWORD_LENGTH} characters.`);
    }
    if (env.NODE_ENV === 'production' && value.startsWith('change-me')) {
      throw new ConfigError(`The ${name} seed password is still the .env.example placeholder.`);
    }
  }
  return {
    warehouse: {
      code: env.SEED_WAREHOUSE_CODE?.trim() || 'DEMO',
      name: env.SEED_WAREHOUSE_NAME?.trim() || 'Demo Warehouse',
      timezone: env.SEED_WAREHOUSE_TIMEZONE?.trim() || 'Asia/Kolkata',
      currency: 'INR',
    },
    users: [
      {
        username: env.SEED_MANAGER_USERNAME?.trim() || 'manager',
        displayName: 'Demo Manager',
        password: passwords.manager,
        role: 'MANAGER',
      },
      {
        username: env.SEED_WORKER_USERNAME?.trim() || 'worker',
        displayName: 'Demo Worker',
        password: passwords.worker,
        role: 'WORKER',
      },
    ],
  };
}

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
