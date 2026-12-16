import { FIXTURE, PEOPLE } from './catalog.js';
import { Actor, ApiError, tally } from './client.js';
import { populationTarget, withPopulationDatabase } from './target.js';
import { applyWorkforce } from './workforce.js';

/**
 * `pnpm demo:workforce` (WF-03): applies only the synthetic FC01 workforce profiles to an FC01 that
 * `pnpm demo:populate` already created. Same target guards as populate (default: loopback application
 * and local *_demo database; `--existing-database` only with the explicit POPULATE_* confirmation).
 * Reads FC01's id from the database to prove the application uses it, then works through the
 * manager API only. Nothing is reset, recreated or deleted.
 */
const env = process.env;
const existingDatabase = process.argv.includes('--existing-database');

async function main(): Promise<void> {
  const target = populationTarget(env, existingDatabase);
  const warehouseId = await withPopulationDatabase(env, existingDatabase, async runtime =>
    (await runtime.query<{ id: string }[]>('SELECT id FROM wms.warehouses WHERE code=$1', [FIXTURE.warehouse.code]))[0]?.id);
  if (!warehouseId) throw new Error(`Warehouse ${FIXTURE.warehouse.code} does not exist: run pnpm demo:populate first. Nothing was changed.`);
  const password = env.POPULATE_MANAGER_PASSWORD?.trim() || env.SEED_MANAGER_PASSWORD?.trim();
  if (!password) throw new Error('POPULATE_MANAGER_PASSWORD (or SEED_MANAGER_PASSWORD) is required.');
  const manager = await Actor.signIn(target.base, PEOPLE[0]!.username, password, FIXTURE.version);
  if (manager.warehouseId !== warehouseId) throw new Error('The application does not use the database that was checked. Nothing was changed.');
  console.info(`FC01 workforce profiles → ${target.base} (database ${target.database} on ${target.host}:${target.port})`);
  const report = await applyWorkforce(manager, text => console.info(text));
  console.info(`  commands     ${tally.applied} applied, ${tally.replayed} replayed`);
  if (report.unqualifiedAssignedTaskIds.length) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof ApiError || error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
