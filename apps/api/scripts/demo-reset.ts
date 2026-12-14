import { resetDemoSchema, withDemoDatabases } from './demo-database.js';
import { describeError, logger } from '../src/logger.js';

/**
 * Empties and re-migrates the disposable demo database. Refuses anything that is not a local
 * database whose name ends in `_demo`. Both URLs and connected identities must match first.
 * This guard cannot distinguish disposable data from valuable data deliberately named *_demo.
 * Not part of the production build.
 */
async function main(): Promise<void> {
  await withDemoDatabases(process.env, async (_runtime, migration) => resetDemoSchema(migration));
}

main().catch((error: unknown) => {
  logger.error('demo reset failed', describeError(error));
  process.exitCode = 1;
});
