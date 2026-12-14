import { createHash, randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prepareLocalDemo, verifyDemoConnections, withDemoDatabases, resetDemoSchema } from '../../scripts/demo-database.js';
import { createDataSource } from '../../src/db/data-source.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createTestDataSource, truncateAll } from '../helpers/database.js';
import { seedFixtures } from '../helpers/fixtures.js';

/** These destructive fixtures may ONLY use dedicated local *_test_demo databases. */
function testDemoUrl(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required; provision the disposable *_test_demo databases in .env.example.`);
  const url = new URL(value);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      !/^[A-Za-z0-9_]+_test_demo$/.test(url.pathname.slice(1)) || url.search || url.hash) {
    throw new Error(`${name} must be an explicit local *_test_demo URL with no options.`);
  }
  return value;
}

describe('local demo initialization safety (FRV-01)', () => {
  let runtime: DataSource;
  let owner: DataSource;
  let sentinel: DataSource;
  let sentinelOwner: DataSource;
  let env: NodeJS.ProcessEnv;

  beforeAll(async () => {
    env = {
      DEMO_DATABASE_URL: testDemoUrl('TEST_DEMO_DATABASE_URL'),
      DEMO_MIGRATION_DATABASE_URL: testDemoUrl('TEST_DEMO_MIGRATION_DATABASE_URL'),
      SEED_MANAGER_PASSWORD: 'demo-safety-manager-password', SEED_WORKER_PASSWORD: 'demo-safety-worker-password',
    };
    const appTarget = new URL(env.DEMO_DATABASE_URL!);
    const sentinelTarget = new URL(testDemoUrl('TEST_SENTINEL_DATABASE_URL'));
    if (appTarget.pathname === sentinelTarget.pathname) throw new Error('Demo safety targets must be distinct disposable databases.');
    // Apply the production guard before creating any fixture schema or seeding either target.
    const sentinelEnv = { DEMO_DATABASE_URL: testDemoUrl('TEST_SENTINEL_DATABASE_URL'), DEMO_MIGRATION_DATABASE_URL: testDemoUrl('TEST_SENTINEL_MIGRATION_DATABASE_URL') };
    for (const pair of [env, sentinelEnv]) {
      await withDemoDatabases(pair, async (_app, migration) => { await runMigrations(migration); });
    }
    runtime = createDataSource({ url: env.DEMO_DATABASE_URL!, ssl: false, poolMax: 2 }, 'demo-safety-app');
    owner = createDataSource({ url: env.DEMO_MIGRATION_DATABASE_URL!, ssl: false, poolMax: 2 }, 'demo-safety-owner');
    sentinel = createDataSource({ url: sentinelEnv.DEMO_DATABASE_URL, ssl: false, poolMax: 2 }, 'demo-safety-sentinel');
    sentinelOwner = createDataSource({ url: sentinelEnv.DEMO_MIGRATION_DATABASE_URL, ssl: false, poolMax: 2 }, 'demo-safety-sentinel-owner');
    await Promise.all([runtime.initialize(), owner.initialize(), sentinel.initialize(), sentinelOwner.initialize()]);
  });

  afterAll(async () => {
    for (const db of [runtime, owner, sentinel, sentinelOwner]) if (db?.isInitialized) await db.destroy();
  });

  beforeEach(async () => {
    for (const [app, migration] of [[runtime, owner], [sentinel, sentinelOwner]] as const) {
      await truncateAll(migration);
      const fixtures = await seedFixtures(app);
      await app.query(`INSERT INTO wms.user_sessions(user_id,token_hash,expires_at)
        VALUES($1,$2,now()+interval '1 hour')`, [fixtures.managerId, createHash('sha256').update(randomUUID()).digest('hex')]);
      await migration.query('CREATE TABLE IF NOT EXISTS wms.demo_safety_marker(id integer PRIMARY KEY)');
      await migration.query('INSERT INTO wms.demo_safety_marker VALUES(1) ON CONFLICT DO NOTHING');
      await migration.query('GRANT SELECT ON wms.demo_safety_marker TO wms_runtime');
    }
  });

  // Hash the entire row snapshots so an assertion cannot print password/session hashes.
  async function fingerprint(db: DataSource): Promise<string> {
    const users = await db.query<unknown[]>('SELECT * FROM wms.users ORDER BY id');
    const sessions = await db.query<unknown[]>('SELECT * FROM wms.user_sessions ORDER BY id');
    const marker = await db.query<unknown[]>('SELECT * FROM wms.demo_safety_marker');
    return createHash('sha256').update(JSON.stringify({ users, sessions, marker })).digest('hex');
  }

  const configurations = [
    ['non-demo runtime', (e: NodeJS.ProcessEnv) => ({ ...e, DEMO_DATABASE_URL: e.DEMO_DATABASE_URL!.replace('_test_demo', '_test') })],
    ['mismatched databases', (e: NodeJS.ProcessEnv) => ({ ...e, DEMO_DATABASE_URL: testDemoUrl('TEST_SENTINEL_DATABASE_URL') })],
    ['mismatched ports', (e: NodeJS.ProcessEnv) => { const url = new URL(e.DEMO_DATABASE_URL!); url.port = String(Number(url.port) + 1); return { ...e, DEMO_DATABASE_URL: url.href }; }],
    ['nonlocal host', (e: NodeJS.ProcessEnv) => ({ ...e, DEMO_MIGRATION_DATABASE_URL: e.DEMO_MIGRATION_DATABASE_URL!.replace('localhost', 'remote.invalid').replace('127.0.0.1', 'remote.invalid') })],
    ['malformed migration', (e: NodeJS.ProcessEnv) => ({ ...e, DEMO_MIGRATION_DATABASE_URL: 'invalid URL' })],
    ['missing runtime', (e: NodeJS.ProcessEnv) => ({ ...e, DEMO_DATABASE_URL: undefined })],
    ['runtime override', (e: NodeJS.ProcessEnv) => ({ ...e, DEMO_DATABASE_URL: `${e.DEMO_DATABASE_URL!}?host=remote.invalid` })],
    ['migration override', (e: NodeJS.ProcessEnv) => ({ ...e, DEMO_MIGRATION_DATABASE_URL: `${e.DEMO_MIGRATION_DATABASE_URL!}?port=9999` })],
  ] as const;

  for (const mode of ['initialize', 'keep', 'reset'] as const) {
    it.each(configurations)(`${mode} refuses %s and leaves both targets, users and sessions unchanged`, async (_name, configure) => {
      const before = await Promise.all([fingerprint(runtime), fingerprint(sentinel)]);
      const invalid = configure(env);
      const action = mode === 'reset'
        ? () => withDemoDatabases(invalid, async (_app, migration) => resetDemoSchema(migration))
        : () => prepareLocalDemo(invalid, mode === 'keep');
      await expect(action()).rejects.toThrow();
      expect(await Promise.all([fingerprint(runtime), fingerprint(sentinel)])).toEqual(before);
    });
  }

  it('rejects actual connected database mismatches before any mutation', async () => {
    const before = await Promise.all([fingerprint(runtime), fingerprint(sentinel)]);
    const database = new URL(env.DEMO_DATABASE_URL!).pathname.slice(1);
    await expect(verifyDemoConnections(sentinel, owner, database)).rejects.toThrow(/identities do not match/);
    await expect(verifyDemoConnections(runtime, sentinelOwner, database)).rejects.toThrow(/identities do not match/);
    expect(await Promise.all([fingerprint(runtime), fingerprint(sentinel)])).toEqual(before);
  });

  it('refuses an existing non-demo runtime target without changing its users or sessions', async () => {
    const nonDemo = createTestDataSource('runtime');
    const nonDemoOwner = createTestDataSource('migrator');
    await Promise.all([nonDemo.initialize(), nonDemoOwner.initialize()]);
    try {
      const fixtures = await seedFixtures(nonDemo);
      await nonDemo.query(`INSERT INTO wms.user_sessions(user_id,token_hash,expires_at)
        VALUES($1,$2,now()+interval '1 hour')`, [fixtures.managerId, createHash('sha256').update(randomUUID()).digest('hex')]);
      await nonDemoOwner.query('CREATE TABLE IF NOT EXISTS wms.demo_safety_marker(id integer PRIMARY KEY)');
      await nonDemoOwner.query('INSERT INTO wms.demo_safety_marker VALUES(1) ON CONFLICT DO NOTHING');
      const before = await Promise.all([fingerprint(owner), fingerprint(nonDemoOwner)]);
      const invalid = { ...env, DEMO_DATABASE_URL: process.env.TEST_DATABASE_URL };
      await expect(prepareLocalDemo(invalid, false)).rejects.toThrow();
      await expect(prepareLocalDemo(invalid, true)).rejects.toThrow();
      await expect(withDemoDatabases(invalid, async (_app, migration) => resetDemoSchema(migration))).rejects.toThrow();
      expect(await Promise.all([fingerprint(owner), fingerprint(nonDemoOwner)])).toEqual(before);
    } finally {
      await Promise.all([nonDemo.destroy(), nonDemoOwner.destroy()]);
    }
  });

  it('a failed second connection leaves both targets unchanged', async () => {
    const before = await Promise.all([fingerprint(runtime), fingerprint(sentinel)]);
    const migration = new URL(env.DEMO_MIGRATION_DATABASE_URL!);
    migration.password = 'intentionally-wrong-test-password';
    await expect(prepareLocalDemo({ ...env, DEMO_MIGRATION_DATABASE_URL: migration.href }, false)).rejects.toThrow();
    expect(await Promise.all([fingerprint(runtime), fingerprint(sentinel)])).toEqual(before);
  });

  it('valid keep verifies live connections without resetting users, sessions or schema', async () => {
    const before = await Promise.all([fingerprint(runtime), fingerprint(sentinel)]);
    await prepareLocalDemo(env, true);
    expect(await Promise.all([fingerprint(runtime), fingerprint(sentinel)])).toEqual(before);
  });

  it('valid initialization resets and seeds only the matched target, not the sentinel', async () => {
    const beforeSentinel = await fingerprint(sentinel);
    await prepareLocalDemo(env, false);
    expect(await runtime.query<{ username: string }[]>('SELECT username FROM wms.users ORDER BY username')).toEqual([{ username: 'manager' }, { username: 'worker' }]);
    expect(await runtime.query<unknown[]>('SELECT id FROM wms.user_sessions')).toHaveLength(0);
    expect(await owner.query<{ marker: string | null }[]>("SELECT to_regclass('wms.demo_safety_marker')::text AS marker")).toEqual([{ marker: null }]);
    expect(await fingerprint(sentinel)).toBe(beforeSentinel);
    // Recreate the marker for the next fixture's fingerprint; successful reset is intentional.
    await owner.query('CREATE TABLE wms.demo_safety_marker(id integer PRIMARY KEY)');
    await owner.query('INSERT INTO wms.demo_safety_marker VALUES(1)');
  });

  it('invalid seed input is rejected before resetting a valid target', async () => {
    const before = await Promise.all([fingerprint(runtime), fingerprint(sentinel)]);
    await expect(prepareLocalDemo({ ...env, SEED_MANAGER_PASSWORD: 'short' }, false)).rejects.toThrow();
    expect(await Promise.all([fingerprint(runtime), fingerprint(sentinel)])).toEqual(before);
  });
});
