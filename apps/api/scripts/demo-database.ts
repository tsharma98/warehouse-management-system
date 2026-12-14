import type { DataSource } from 'typeorm';
import { createDataSource } from '../src/db/data-source.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedInputFromEnv } from '../src/db/seed-input.js';
import { seedDemoData, seedInputSchema } from '../src/db/seed.js';
import { logger } from '../src/logger.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
type DemoUrlVariable = 'DEMO_DATABASE_URL' | 'DEMO_MIGRATION_DATABASE_URL';

interface DemoTarget {
  url: string;
  host: string;
  database: string;
  port: number;
}

/** Explicit TCP URLs only: no pg query options, sockets, implicit credentials or alternate hosts. */
function parseDemoUrl(env: NodeJS.ProcessEnv, name: DemoUrlVariable): DemoTarget {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required (see .env.example).`);
  try {
    const url = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Use a postgres:// URL.');
    if (!LOCAL_HOSTS.has(url.hostname)) throw new Error('Only a local loopback host is allowed.');
    if (url.search || url.hash) throw new Error('URL query options and fragments are not allowed.');
    if (!url.username || !url.password) throw new Error('Explicit role credentials are required.');
    // Validate percent escapes as well; neither URL validation nor an error may expose credentials.
    decodeURIComponent(url.username);
    decodeURIComponent(url.password);
    const database = decodeURIComponent(url.pathname.slice(1));
    if (!/^[A-Za-z0-9_]+_demo$/.test(database) || database.length > 63) {
      throw new Error('The disposable database name must end in _demo (ASCII letters, digits and underscores only, at most 63 characters).');
    }
    const port = Number(url.port || '5432');
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid database port.');
    // The driver would take an omitted port from PGPORT, so connect to the validated one explicitly.
    url.port = String(port);
    return { url: url.href, host: url.hostname, database, port };
  } catch {
    throw new Error(`${name} must be an explicit local postgres:// URL for a *_demo database, with no query options or fragment.`);
  }
}

export function demoDatabaseTargets(env: NodeJS.ProcessEnv) {
  const runtime = parseDemoUrl(env, 'DEMO_DATABASE_URL');
  const migration = parseDemoUrl(env, 'DEMO_MIGRATION_DATABASE_URL');
  // Do not assume different loopback listeners/aliases reach the same server.
  if (runtime.host !== migration.host || runtime.database !== migration.database || runtime.port !== migration.port) {
    throw new Error('Demo runtime and migration URLs must identify the same local host, database and port.');
  }
  return { runtime, migration };
}

interface ConnectedIdentity {
  database: string;
  address: string | null;
  port: number | null;
}

/** Read the actual destination on both connections before allowing any destructive or seed work. */
export async function verifyDemoConnections(runtime: DataSource, migration: DataSource, database: string): Promise<void> {
  const sql = 'SELECT current_database() AS database, inet_server_addr()::text AS address, inet_server_port() AS port';
  const [app] = await runtime.query<ConnectedIdentity[]>(sql);
  const [owner] = await migration.query<ConnectedIdentity[]>(sql);
  if (!app || !owner || app.database !== database || owner.database !== database ||
      app.address === null || app.port === null || owner.address !== app.address || owner.port !== app.port) {
    throw new Error('Connected demo database identities do not match the validated target. Nothing was initialized.');
  }
}

export async function withDemoDatabases<T>(
  env: NodeJS.ProcessEnv,
  work: (runtime: DataSource, migration: DataSource) => Promise<T>,
): Promise<T> {
  const targets = demoDatabaseTargets(env);
  const runtime = createDataSource({ url: targets.runtime.url, ssl: false, poolMax: 1 }, 'wms-demo-runtime');
  const migration = createDataSource({ url: targets.migration.url, ssl: false, poolMax: 1 }, 'wms-demo-migration');
  try {
    await runtime.initialize();
    await migration.initialize();
    await verifyDemoConnections(runtime, migration, targets.runtime.database);
    return await work(runtime, migration);
  } finally {
    if (migration.isInitialized) await migration.destroy();
    if (runtime.isInitialized) await runtime.destroy();
  }
}

export async function resetDemoSchema(migration: DataSource): Promise<void> {
  await migration.query('DROP SCHEMA IF EXISTS wms CASCADE');
  const applied = await runMigrations(migration);
  logger.info('demo database reset', { migrations: applied.length });
}

/** The same verified pools perform reset and seed. --keep verifies both and writes nothing. */
export async function prepareLocalDemo(env: NodeJS.ProcessEnv, keep: boolean): Promise<void> {
  // Check both targets before even parsing seed input, and all seed input before resetting.
  demoDatabaseTargets(env);
  const input = keep ? null : seedInputSchema.parse(seedInputFromEnv(env));
  await withDemoDatabases(env, async (runtime, migration) => {
    if (input === null) return;
    await resetDemoSchema(migration);
    await seedDemoData(runtime, input);
    logger.info('demo data seeded', { warehouseCode: input.warehouse.code });
  });
}
