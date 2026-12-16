import type { DataSource } from 'typeorm';
import { loadDatabaseConfig } from '../../src/config.js';
import { createDataSource } from '../../src/db/data-source.js';
import { demoDatabaseTargets, withDemoDatabases } from '../demo-database.js';
import { demoBaseUrl } from './client.js';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Explicit operator mode for non-resetting FC01 population; ordinary demo guards stay intact. */
export function populationTarget(env: NodeJS.ProcessEnv, existingDatabase = false) {
  if (!existingDatabase) {
    const target = demoDatabaseTargets(env).runtime;
    return { base: demoBaseUrl(env), database: target.database, host: target.host, port: target.port, config: null };
  }
  let app: URL, db: URL;
  try { app = new URL(env.POPULATE_URL ?? ''); db = new URL(env.POPULATE_DATABASE_URL ?? ''); }
  catch { throw new Error('Explicit POPULATE_URL and POPULATE_DATABASE_URL are required for --existing-database.'); }
  if (app.username || app.password || app.search || app.hash || app.pathname !== '/' ||
      (app.protocol !== 'https:' && !(LOOPBACK.has(app.hostname) && app.protocol === 'http:'))) {
    throw new Error('POPULATE_URL must be an HTTPS origin (HTTP is allowed only on loopback).');
  }
  if (env.POPULATE_CONFIRM !== `FC01@${app.origin}`) throw new Error('Set POPULATE_CONFIRM to FC01@ followed by the exact application origin.');
  if (!db.username || !db.password || db.search || db.hash || !db.pathname.slice(1)) throw new Error('Use an explicit database URL with role credentials and no query/fragment.');
  if (!LOOPBACK.has(db.hostname) && env.DATABASE_SSL !== 'verify-full') throw new Error('Existing remote database population requires DATABASE_SSL=verify-full.');
  const config = loadDatabaseConfig(env, 'POPULATE_DATABASE_URL');
  return { base: app.origin, database: decodeURIComponent(db.pathname.slice(1)), host: db.hostname, port: Number(db.port || 5432), config };
}

export async function withPopulationDatabase<T>(env: NodeJS.ProcessEnv, existingDatabase: boolean, work: (runtime: DataSource) => Promise<T>): Promise<T> {
  const target = populationTarget(env, existingDatabase);
  if (!target.config) return withDemoDatabases(env, runtime => work(runtime));
  const runtime = createDataSource({ ...target.config, poolMax: 1 }, 'wms-fc01-populate');
  try {
    await runtime.initialize();
    const [identity] = await runtime.query<{ database: string; role: string }[]>('SELECT current_database() AS database,current_user AS role');
    if (identity?.database !== target.database || identity.role !== 'wms_runtime') throw new Error('Population must connect to the named database as wms_runtime.');
    return await work(runtime);
  } finally { if (runtime.isInitialized) await runtime.destroy(); }
}
