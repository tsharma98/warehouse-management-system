import { randomUUID } from 'node:crypto';
import { commandResponseSchema, type CommandResponse } from '@wms/contracts';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDataSource } from '../../src/db/data-source.js';
import { payloadHash } from '../../src/modules/operations/canonical.js';
import { createCommandRunner, DEFAULT_LOCK_TIMEOUT_MS } from '../../src/modules/operations/run-command.js';
import type { Clock } from '../../src/time.js';
import { cookieHeader, errorOf, login, ORIGIN, sessionToken } from '../helpers/app.js';
import { buildProbeApp, dropProbeSchema, installProbeSchema, type ProbeHooks, type ProbeResult } from '../helpers/command-probe.js';
import { createTestDataSource, isolatedTestUrl, truncateAll } from '../helpers/database.js';
import { PASSWORDS, seedFixtures, type Fixtures } from '../helpers/fixtures.js';
import { deadlockCheckPassed, holdLock, lockWaiters, release, track } from '../helpers/locks.js';

/**
 * FOUNDATION-002 transactional command kernel (ARCHITECTURE §4, D-023–D-026; AT-14, AT-16) against
 * real PostgreSQL, driven over HTTP through test-only probe commands (tests/helpers/command-probe.ts).
 * Concurrency uses separate connections, real row locks and pg_stat_activity barriers.
 */

/** 2026-12-15T19:00Z is still the 15th in UTC but already the 16th in India (Asia/Kolkata). */
const CLOCK_INSTANT = new Date('2026-12-15T19:00:00.000Z');

class FakeClock implements Clock {
  calls = 0;
  now(): Date {
    this.calls++;
    return new Date(CLOCK_INSTANT);
  }
}

async function sqlState(query: Promise<unknown>): Promise<string | undefined> {
  try {
    await query;
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return undefined;
}

type Verb = 'increment' | 'decrement' | 'assign';

describe('transactional command kernel', () => {
  let runtime: DataSource;
  let owner: DataSource;
  /** Runtime-role connection that sees the runtime role's own backends in pg_stat_activity. */
  let observer: DataSource;
  let fixtures: Fixtures;
  let hooks: ProbeHooks;
  let clock: FakeClock;
  let app: Express;
  let tokens: { manager: string; worker: string; otherManager: string };

  const buildApp = (lockTimeoutMs?: number) =>
    buildProbeApp(runtime, createCommandRunner({ dataSource: runtime, clock, ...(lockTimeoutMs ? { lockTimeoutMs } : {}) }), hooks);

  beforeAll(async () => {
    // Larger than the default test pool: several command transactions are held open at once.
    runtime = createDataSource({ url: isolatedTestUrl('TEST_DATABASE_URL'), ssl: false, poolMax: 10 }, 'wms-test-kernel');
    owner = createTestDataSource('migrator');
    observer = createTestDataSource('runtime');
    await Promise.all([runtime.initialize(), owner.initialize(), observer.initialize()]);
    await installProbeSchema(owner);
  });
  afterAll(async () => {
    await dropProbeSchema(owner);
    await Promise.all([runtime.destroy(), owner.destroy(), observer.destroy()]);
  });
  beforeEach(async () => {
    await truncateAll(owner);
    await owner.query('TRUNCATE kernel_probe.counters');
    fixtures = await seedFixtures(runtime);
    hooks = { executions: [] };
    clock = new FakeClock();
    app = buildApp();
    const signIn = async (username: string, password: string) => sessionToken(await login(app, username, password));
    tokens = {
      manager: await signIn('manager', PASSWORDS.manager),
      worker: await signIn('worker', PASSWORDS.worker),
      otherManager: await signIn('other-manager', PASSWORDS.otherManager),
    };
  });

  function command(
    token: string,
    verb: Verb,
    name: string,
    payload: object | string,
    key: string | null,
    options: { app?: Express; warehouseId?: string } = {},
  ) {
    const req = request(options.app ?? app)
      .post(`/api/v1/warehouses/${options.warehouseId ?? fixtures.warehouseId}/probes/${name}/${verb}`)
      .set('Origin', ORIGIN)
      .set('Cookie', cookieHeader(token))
      .type('json');
    if (key !== null) req.set('Idempotency-Key', key);
    return req.send(payload);
  }
  const lookup = (token: string | null, key: string, warehouseId = fixtures.warehouseId) => {
    const req = request(app).get(`/api/v1/warehouses/${warehouseId}/operations/${key}`);
    return token ? req.set('Cookie', cookieHeader(token)) : req;
  };
  const body = (res: Response): CommandResponse => commandResponseSchema.parse(res.body);
  const valueOf = (res: Response) => (body(res).result as ProbeResult).value;
  const probe = async (name: string, warehouseId = fixtures.warehouseId) =>
    (
      await owner.query<{ value: number; held: boolean; assignee_user_id: string | null }[]>(
        `SELECT value, held, assignee_user_id FROM kernel_probe.counters WHERE warehouse_id = $1 AND name = $2`,
        [warehouseId, name],
      )
    )[0];
  const history = async () =>
    (
      await owner.query<{ operations: number; audit: number }[]>(
        `SELECT (SELECT count(*)::int FROM wms.operations) AS operations,
                (SELECT count(*)::int FROM wms.audit_events) AS audit`,
      )
    )[0];
  const holdWarehouse = (warehouseId = fixtures.warehouseId) =>
    holdLock(owner, 'SELECT id FROM wms.warehouses WHERE id = $1 FOR UPDATE', [warehouseId]);

  describe('idempotency (AT-14, NFR-003)', () => {
    it('executes a new key once and replays the stored result for the same request', async () => {
      const key = randomUUID();
      const first = await command(tokens.worker, 'increment', 'p1', { by: 2, note: 'first count' }, key);
      expect(first.status).toBe(200);
      const original = body(first);
      expect(original).toMatchObject({
        idempotencyKey: key,
        command: 'probe.increment',
        target: 'p1',
        outcome: 'APPLIED',
        reason: 'first count',
        recordedAt: CLOCK_INSTANT.toISOString(),
        replayed: false,
        result: { value: 2, held: false },
      });

      const again = await command(tokens.worker, 'increment', 'p1', { by: 2, note: 'first count' }, key);
      expect(again.status).toBe(200);
      expect(body(again)).toEqual({ ...original, replayed: true });
      const looked = await lookup(tokens.worker, key);
      expect(looked.status).toBe(200);
      expect(body(looked)).toEqual({ ...original, replayed: true });

      expect(hooks.executions).toHaveLength(1);
      expect(await probe('p1')).toMatchObject({ value: 2 });
      expect(await history()).toEqual({ operations: 1, audit: 1 });
    });

    it('executes concurrent requests with the same key exactly once', async () => {
      const key = randomUUID();
      const blocker = await holdWarehouse();
      let responses: Response[];
      try {
        const pending = Array.from({ length: 4 }, () => track(command(tokens.worker, 'increment', 'p1', { by: 1 }, key)));
        await lockWaiters(observer, 4, pending);
        await release(blocker, 'commit');
        responses = await Promise.all(pending.map((item) => item.promise));
      } finally {
        await release(blocker, 'rollback');
      }
      expect(responses.map((res) => res.status)).toEqual([200, 200, 200, 200]);
      const bodies = responses.map(body);
      expect(new Set(bodies.map((item) => item.operationId)).size).toBe(1);
      expect(bodies.filter((item) => !item.replayed)).toHaveLength(1);
      expect(bodies.map((item) => item.result)).toEqual(Array(4).fill({ value: 1, held: false }));
      expect(hooks.executions).toHaveLength(1);
      expect(await probe('p1')).toMatchObject({ value: 1 });
      expect(await history()).toEqual({ operations: 1, audit: 1 });
    });

    it('lets only one of two concurrent different requests under one key execute; the other gets 409', async () => {
      const key = randomUUID();
      const blocker = await holdWarehouse();
      let responses: Response[];
      try {
        const pending = [{ by: 1 }, { by: 5 }].map((payload) => track(command(tokens.worker, 'increment', 'p1', payload, key)));
        await lockWaiters(observer, 2, pending);
        await release(blocker, 'commit');
        responses = await Promise.all(pending.map((item) => item.promise));
      } finally {
        await release(blocker, 'rollback');
      }
      expect(responses.map((res) => res.status).sort()).toEqual([200, 409]);
      const winner = responses.find((res) => res.status === 200)!;
      const loser = responses.find((res) => res.status === 409)!;
      expect(errorOf(loser).code).toBe('IDEMPOTENCY_CONFLICT');
      expect(await probe('p1')).toMatchObject({ value: valueOf(winner) });
      expect(hooks.executions).toHaveLength(1);
      expect(await history()).toEqual({ operations: 1, audit: 1 });
    });

    it.each([
      ['command', 'decrement', 'p1', { by: 1 }],
      ['target', 'increment', 'p2', { by: 1 }],
      ['payload', 'increment', 'p1', { by: 2 }],
      ['reason', 'increment', 'p1', { by: 1, note: 'another reason' }],
    ] as const)('rejects a changed %s under an existing key with 409 and no effects', async (_label, verb, name, payload) => {
      const key = randomUUID();
      expect((await command(tokens.worker, 'increment', 'p1', { by: 1 }, key)).status).toBe(200);
      const changed = await command(tokens.worker, verb, name, payload, key);
      expect(changed.status).toBe(409);
      expect(errorOf(changed).code).toBe('IDEMPOTENCY_CONFLICT');
      expect(hooks.executions).toHaveLength(1);
      expect(await probe('p1')).toMatchObject({ value: 1 });
      expect(await probe('p2')).toBeUndefined();
      expect(await history()).toEqual({ operations: 1, audit: 1 });
    });

    it('treats the same validated payload as the same request (key order, schema normalization)', async () => {
      const key = randomUUID();
      const first = await command(tokens.worker, 'increment', 'p1', { by: 3, note: 'cycle count' }, key);
      const again = await command(tokens.worker, 'increment', 'p1', '{"note":"  cycle count  ","by":3}', key);
      expect(again.status).toBe(200);
      expect(body(again)).toEqual({ ...body(first), replayed: true });
      const [row] = await owner.query<{ request_hash: string }[]>('SELECT request_hash FROM wms.operations');
      expect(row?.request_hash).toBe(payloadHash({ by: 3, note: 'cycle count' }));
    });

    it('scopes keys to the actor: another actor reusing a key never receives its stored result', async () => {
      const key = randomUUID();
      const managerRun = await command(tokens.manager, 'increment', 'p1', { by: 1 }, key);
      expect(managerRun.status).toBe(200);
      // New for the worker, so the worker's role is checked: no access to the manager's operation.
      const denied = await command(tokens.worker, 'assign', 'p1', { assigneeUserId: null }, key);
      expect(denied.status).toBe(403);
      const workerRun = await command(tokens.worker, 'increment', 'p1', { by: 1 }, key);
      expect(workerRun.status).toBe(200);
      expect(body(workerRun)).toMatchObject({ replayed: false, result: { value: 2 } });
      expect(body(workerRun).operationId).not.toBe(body(managerRun).operationId);
      expect(await history()).toEqual({ operations: 2, audit: 2 });
    });

    it.each([[null], ['not-a-uuid']])('requires a UUID Idempotency-Key (got %s) and changes nothing', async (key) => {
      const res = await command(tokens.worker, 'increment', 'p1', { by: 1 }, key);
      expect(res.status).toBe(400);
      expect(errorOf(res).code).toBe('VALIDATION_FAILED');
      expect(hooks.executions).toHaveLength(0);
      expect(await history()).toEqual({ operations: 0, audit: 0 });
    });
  });

  describe('atomicity (AT-16, NFR-001, INV-13)', () => {
    it.each([
      ['an unexpected error', 'error', 500, 'INTERNAL_ERROR'],
      ['a business rejection', 'rejected', 403, 'FORBIDDEN'],
    ] as const)('rolls back every write when the command fails after writing (%s); the key stays unused', async (_label, failure, status, code) => {
      const key = randomUUID();
      hooks.failAfterWrite = failure;
      const failed = await command(tokens.worker, 'increment', 'p1', { by: 4 }, key);
      expect(failed.status).toBe(status);
      expect(errorOf(failed).code).toBe(code);
      expect(hooks.executions).toHaveLength(1);
      // The probe row the handler inserted and updated is gone, and so is its audit event.
      expect(await probe('p1')).toBeUndefined();
      expect(await history()).toEqual({ operations: 0, audit: 0 });

      hooks.failAfterWrite = undefined;
      const retried = await command(tokens.worker, 'increment', 'p1', { by: 4 }, key);
      expect(retried.status).toBe(200);
      expect(body(retried)).toMatchObject({ replayed: false, result: { value: 4 } });
      expect(await probe('p1')).toMatchObject({ value: 4 });
      expect(await history()).toEqual({ operations: 1, audit: 1 });
    });

    it('rolls back earlier writes when a database constraint fails midway, without leaking SQL', async () => {
      expect((await command(tokens.worker, 'increment', 'p1', { by: 2 }, randomUUID())).status).toBe(200);
      const failed = await command(tokens.worker, 'decrement', 'p1', { by: 3 }, randomUUID());
      expect(failed.status).toBe(500);
      expect(errorOf(failed).code).toBe('INTERNAL_ERROR');
      expect(JSON.stringify(failed.body)).not.toMatch(/counters|check|violat|kernel_probe/i);
      expect(await probe('p1')).toMatchObject({ value: 2 });
      expect(await history()).toEqual({ operations: 1, audit: 1 });
    });

    it('rolls back the business change when its operation record cannot be written', async () => {
      await owner.query('REVOKE INSERT ON wms.operations FROM wms_runtime');
      try {
        const failed = await command(tokens.worker, 'increment', 'p1', { by: 1 }, randomUUID());
        expect(failed.status).toBe(500);
      } finally {
        await owner.query('GRANT INSERT ON wms.operations TO wms_runtime');
      }
      expect(hooks.executions).toHaveLength(1);
      expect(await probe('p1')).toBeUndefined();
      expect(await history()).toEqual({ operations: 0, audit: 0 });
    });

    it('commits a business hold with its result, replays it, and runs a new key as a new attempt', async () => {
      await command(tokens.worker, 'increment', 'p1', { by: 10, max: 10 }, randomUUID());
      const holdKey = randomUUID();
      const held = await command(tokens.worker, 'increment', 'p1', { by: 1, max: 10 }, holdKey);
      expect(held.status).toBe(200);
      expect(body(held)).toMatchObject({ outcome: 'HELD', replayed: false, result: { value: 10, held: true } });
      // The hold's own state and audit are committed.
      expect(await probe('p1')).toMatchObject({ value: 10, held: true });
      expect(await history()).toEqual({ operations: 2, audit: 2 });

      // Capacity frees up. The held key still replays the hold; it is not executed again.
      await command(tokens.worker, 'decrement', 'p1', { by: 5 }, randomUUID());
      const replay = await command(tokens.worker, 'increment', 'p1', { by: 1, max: 10 }, holdKey);
      expect(body(replay)).toEqual({ ...body(held), replayed: true });
      expect(await probe('p1')).toMatchObject({ value: 5 });

      // A new logical attempt uses a new key.
      const retry = await command(tokens.worker, 'increment', 'p1', { by: 1, max: 10 }, randomUUID());
      expect(body(retry)).toMatchObject({ outcome: 'APPLIED', replayed: false, result: { value: 6, held: false } });
      expect(hooks.executions).toHaveLength(4);
      expect(await history()).toEqual({ operations: 4, audit: 4 });
    });
  });

  describe('historical replay and authorization (D-024, D-025)', () => {
    it('replays the original result after the state it was based on has changed', async () => {
      const firstKey = randomUUID();
      const first = await command(tokens.worker, 'increment', 'p1', { by: 5, max: 10 }, firstKey);
      await command(tokens.worker, 'increment', 'p1', { by: 5, max: 10 }, randomUUID());
      // Executed now, the first request would be held (10 + 5 > 10). The replay returns what happened.
      const replay = await command(tokens.worker, 'increment', 'p1', { by: 5, max: 10 }, firstKey);
      expect(body(replay)).toEqual({ ...body(first), replayed: true });
      expect(body(replay)).toMatchObject({ outcome: 'APPLIED', result: { value: 5 } });
      expect(await probe('p1')).toMatchObject({ value: 10, held: false });
      expect(hooks.executions).toHaveLength(2);
    });

    it("replays a worker's operation after reassignment, while a new attempt by that worker is refused", async () => {
      await command(tokens.manager, 'assign', 'p1', { assigneeUserId: fixtures.workerId }, randomUUID());
      const workerKey = randomUUID();
      const original = await command(tokens.worker, 'increment', 'p1', { by: 1 }, workerKey);
      expect(original.status).toBe(200);
      await command(tokens.manager, 'assign', 'p1', { assigneeUserId: fixtures.managerId }, randomUUID());

      const replay = await command(tokens.worker, 'increment', 'p1', { by: 1 }, workerKey);
      expect(replay.status).toBe(200);
      expect(body(replay)).toEqual({ ...body(original), replayed: true });
      const fresh = await command(tokens.worker, 'increment', 'p1', { by: 1 }, randomUUID());
      expect(fresh.status).toBe(403);
      expect(errorOf(fresh).code).toBe('FORBIDDEN');

      expect(body(await lookup(tokens.worker, workerKey))).toEqual({ ...body(original), replayed: true });
      expect((await lookup(tokens.manager, workerKey)).status).toBe(404);
      expect(await probe('p1')).toMatchObject({ value: 1, assignee_user_id: fixtures.managerId });
      expect(await history()).toEqual({ operations: 3, audit: 3 });
    });

    it("refuses replay and lookup once the actor's warehouse access is revoked", async () => {
      const key = randomUUID();
      await command(tokens.worker, 'increment', 'p1', { by: 1 }, key);
      await owner.query('UPDATE wms.warehouse_memberships SET active = false WHERE user_id = $1', [fixtures.workerId]);
      const replay = await command(tokens.worker, 'increment', 'p1', { by: 1 }, key);
      expect(replay.status).toBe(403);
      expect(replay.body).not.toHaveProperty('operationId');
      expect((await lookup(tokens.worker, key)).status).toBe(403);
      expect(await history()).toEqual({ operations: 1, audit: 1 });
    });

    it("refuses unauthenticated callers, other warehouses' managers and workers running manager commands", async () => {
      const anonymous = await request(app)
        .post(`/api/v1/warehouses/${fixtures.warehouseId}/probes/p1/increment`)
        .set('Origin', ORIGIN)
        .set('Idempotency-Key', randomUUID())
        .send({ by: 1 });
      expect(anonymous.status).toBe(401);
      expect((await command(tokens.otherManager, 'increment', 'p1', { by: 1 }, randomUUID())).status).toBe(403);
      const workerAssign = await command(tokens.worker, 'assign', 'p1', { assigneeUserId: fixtures.workerId }, randomUUID());
      expect(workerAssign.status).toBe(403);
      expect(hooks.executions).toHaveLength(0);
      expect(await probe('p1')).toBeUndefined();
      expect(await history()).toEqual({ operations: 0, audit: 0 });
    });

    it.each([
      ['membership deactivated', 'UPDATE wms.warehouse_memberships SET active = false WHERE user_id = $1', 403],
      ['user deactivated', 'UPDATE wms.users SET active = false WHERE id = $1', 401],
      ['sessions revoked', 'UPDATE wms.user_sessions SET revoked_at = statement_timestamp() WHERE user_id = $1', 401],
    ] as const)('revalidates the actor under the warehouse lock (%s while the command waited)', async (_label, sql, status) => {
      const blocker = await holdWarehouse();
      let res: Response;
      try {
        const pending = track(command(tokens.worker, 'increment', 'p1', { by: 1 }, randomUUID()));
        await lockWaiters(observer, 1, [pending]);
        // Committed while the command, already past authentication and the pre-check, waits for the warehouse.
        await blocker.query(sql, [fixtures.workerId]);
        await release(blocker, 'commit');
        res = await pending.promise;
      } finally {
        await release(blocker, 'rollback');
      }
      expect(res.status).toBe(status);
      expect(hooks.executions).toHaveLength(0);
      expect(clock.calls).toBe(0);
      expect(await probe('p1')).toBeUndefined();
      expect(await history()).toEqual({ operations: 0, audit: 0 });
    });

    it("looks up only the caller's own committed operations", async () => {
      const key = randomUUID();
      await command(tokens.manager, 'increment', 'p1', { by: 1 }, key);
      expect((await lookup(tokens.manager, key)).status).toBe(200);
      const unknown = await lookup(tokens.manager, randomUUID());
      expect(unknown.status).toBe(404);
      expect(errorOf(unknown).message).toMatch(/retry it with the same key and payload/);
      expect((await lookup(tokens.manager, 'not-a-uuid')).status).toBe(400);
      expect((await lookup(tokens.worker, key)).status).toBe(404);
      expect((await lookup(tokens.otherManager, key)).status).toBe(403);
      expect((await lookup(tokens.otherManager, key, fixtures.otherWarehouseId)).status).toBe(404);
      expect((await lookup(null, key)).status).toBe(401);
    });
  });

  describe('warehouse lock, clock and retryable conflicts (D-016, D-023, D-027)', () => {
    it('runs READ COMMITTED with a 5 s local lock timeout and reads the clock only after the warehouse lock', async () => {
      expect(DEFAULT_LOCK_TIMEOUT_MS).toBe(5_000);
      const blocker = await holdWarehouse();
      let res: Response;
      try {
        const pending = track(command(tokens.worker, 'increment', 'p1', { by: 1 }, randomUUID()));
        await lockWaiters(observer, 1, [pending]);
        expect(clock.calls).toBe(0);
        await release(blocker, 'commit');
        res = await pending.promise;
      } finally {
        await release(blocker, 'rollback');
      }
      expect(res.status).toBe(200);
      expect(clock.calls).toBe(1);
      expect(hooks.executions).toEqual([
        expect.objectContaining({ lockTimeout: '5s', isolation: 'read committed', businessDate: '2026-12-16' }),
      ]);
      // SET LOCAL: the timeout ended with the transaction and does not leak through the pool.
      const [setting] = await runtime.query<{ value: string }[]>(`SELECT current_setting('lock_timeout') AS value`);
      expect(setting?.value).toBe('0');
    });

    it("derives the business date in each warehouse's time zone from the injected clock", async () => {
      const demo = await command(tokens.worker, 'increment', 'p1', { by: 1 }, randomUUID());
      const other = await command(tokens.otherManager, 'increment', 'p1', { by: 1 }, randomUUID(), {
        warehouseId: fixtures.otherWarehouseId,
      });
      expect([demo.status, other.status]).toEqual([200, 200]);
      // DEMO is Asia/Kolkata, OTHER is UTC.
      expect(hooks.executions.map((execution) => execution.businessDate)).toEqual(['2026-12-16', '2026-12-15']);
      expect(body(demo).recordedAt).toBe(CLOCK_INSTANT.toISOString());
      expect(body(other).recordedAt).toBe(CLOCK_INSTANT.toISOString());
    });

    it('serializes concurrent commands on one warehouse: no lost update even without row locks', async () => {
      const blocker = await holdWarehouse();
      let responses: Response[];
      try {
        const pending = Array.from({ length: 4 }, () =>
          track(command(tokens.worker, 'increment', 'p1', { by: 1 }, randomUUID())),
        );
        await lockWaiters(observer, 4, pending);
        await release(blocker, 'commit');
        responses = await Promise.all(pending.map((item) => item.promise));
      } finally {
        await release(blocker, 'rollback');
      }
      expect(responses.map((res) => res.status)).toEqual([200, 200, 200, 200]);
      expect(responses.map(valueOf).sort()).toEqual([1, 2, 3, 4]);
      expect(await probe('p1')).toMatchObject({ value: 4 });
      expect(await history()).toEqual({ operations: 4, audit: 4 });
    });

    it("locks only the command's warehouse: another warehouse's command proceeds", async () => {
      const blocker = await holdWarehouse();
      try {
        const other = await command(tokens.otherManager, 'increment', 'p1', { by: 1 }, randomUUID(), {
          warehouseId: fixtures.otherWarehouseId,
        });
        expect(other.status).toBe(200);
      } finally {
        await release(blocker, 'rollback');
      }
      expect(await probe('p1', fixtures.otherWarehouseId)).toMatchObject({ value: 1 });
    });

    it('maps a lock timeout to a retryable 503 that records nothing; the same key then executes once', async () => {
      const quickApp = buildApp(200);
      const key = randomUUID();
      const blocker = await holdWarehouse();
      let timedOut: Response;
      try {
        timedOut = await command(tokens.worker, 'increment', 'p1', { by: 1 }, key, { app: quickApp });
      } finally {
        await release(blocker, 'rollback');
      }
      expect(timedOut.status).toBe(503);
      expect(errorOf(timedOut)).toEqual({
        code: 'SERVICE_UNAVAILABLE',
        message: 'The warehouse is busy. Retry the same request with the same Idempotency-Key.',
      });
      expect(hooks.executions).toHaveLength(0);
      expect(await history()).toEqual({ operations: 0, audit: 0 });

      const retried = await command(tokens.worker, 'increment', 'p1', { by: 1 }, key, { app: quickApp });
      expect(retried.status).toBe(200);
      expect(body(retried).replayed).toBe(false);
      expect(await probe('p1')).toMatchObject({ value: 1 });
    });

    /**
     * Two transactions taking the same locks in opposite orders: the command holds the warehouse and
     * wants the probe row, the other one holds the probe row and wants the warehouse. PostgreSQL may
     * abort either of them, so each test fixes the victim by letting the survivor wait first
     * (see deadlockCheckPassed). Neither outcome may apply the command twice or lose it.
     */
    const holdProbe = () =>
      holdLock(owner, `SELECT id FROM kernel_probe.counters WHERE warehouse_id = $1 AND name = 'p1' FOR UPDATE`, [fixtures.warehouseId]);
    const wantWarehouse = (other: Awaited<ReturnType<typeof holdProbe>>) =>
      other.query('SELECT id FROM wms.warehouses WHERE id = $1 FOR UPDATE', [fixtures.warehouseId]);

    it('maps a deadlock to a retryable 503 that records nothing; the same key then executes once', async () => {
      await command(tokens.worker, 'increment', 'p1', { by: 3 }, randomUUID());
      const key = randomUUID();
      const rowLockErrors: unknown[] = (hooks.rowLockErrors = []);
      const reached = Promise.withResolvers<void>();
      const proceed = Promise.withResolvers<void>();
      hooks.beforeRowLock = async () => {
        reached.resolve();
        await proceed.promise;
      };
      const other = await holdProbe();
      let res: Response;
      try {
        const pending = track(command(tokens.worker, 'decrement', 'p1', { by: 1 }, key));
        await Promise.race([reached.promise, pending.promise]);
        const otherWait = track(wantWarehouse(other));
        await deadlockCheckPassed(observer, [pending, otherWait]);
        // The command now closes the cycle, and only its own check is still to come.
        proceed.resolve();
        res = await pending.promise;
        await otherWait.promise;
      } finally {
        proceed.resolve();
        await release(other, 'rollback');
      }
      hooks.beforeRowLock = undefined;
      expect(rowLockErrors).toEqual(['40P01']);
      expect(res.status).toBe(503);
      expect(errorOf(res)).toEqual({
        code: 'SERVICE_UNAVAILABLE',
        message: 'The warehouse is busy. Retry the same request with the same Idempotency-Key.',
      });
      expect(await probe('p1')).toMatchObject({ value: 3 });
      expect(await history()).toEqual({ operations: 1, audit: 1 });

      const retried = await command(tokens.worker, 'decrement', 'p1', { by: 1 }, key);
      expect(body(retried)).toMatchObject({ replayed: false, result: { value: 2 } });
      const replayed = await command(tokens.worker, 'decrement', 'p1', { by: 1 }, key);
      expect(body(replayed)).toMatchObject({ replayed: true, result: { value: 2 } });
      expect(await probe('p1')).toMatchObject({ value: 2 });
      expect(await history()).toEqual({ operations: 2, audit: 2 });
    });

    it('completes the command once when PostgreSQL aborts the other transaction of a deadlock', async () => {
      await command(tokens.worker, 'increment', 'p1', { by: 3 }, randomUUID());
      const key = randomUUID();
      const rowLockErrors: unknown[] = (hooks.rowLockErrors = []);
      const other = await holdProbe();
      let res: Response;
      try {
        const pending = track(command(tokens.worker, 'decrement', 'p1', { by: 1 }, key));
        await deadlockCheckPassed(observer, [pending]);
        expect(await sqlState(wantWarehouse(other))).toBe('40P01');
        res = await pending.promise;
      } finally {
        await release(other, 'rollback');
      }
      expect(rowLockErrors).toEqual([]);
      expect(res.status).toBe(200);
      expect(body(res)).toMatchObject({ replayed: false, result: { value: 2 } });
      const replayed = await command(tokens.worker, 'decrement', 'p1', { by: 1 }, key);
      expect(body(replayed)).toMatchObject({ replayed: true, result: { value: 2 } });
      expect(await probe('p1')).toMatchObject({ value: 2 });
      expect(await history()).toEqual({ operations: 2, audit: 2 });
    });
  });

  describe('operation and audit records', () => {
    it('commits the operation, its audit event and the business change together, as append-only history', async () => {
      const key = randomUUID();
      const response = body(await command(tokens.worker, 'increment', 'p1', { by: 2, note: 'counted' }, key));
      const operations = await owner.query<Record<string, unknown>[]>(
        `SELECT id, warehouse_id, actor_user_id, idempotency_key, command, target, request_hash, http_status,
                outcome, result, reason, created_at
           FROM wms.operations`,
      );
      expect(operations).toEqual([
        {
          id: response.operationId,
          warehouse_id: fixtures.warehouseId,
          actor_user_id: fixtures.workerId,
          idempotency_key: key,
          command: 'probe.increment',
          target: 'p1',
          request_hash: payloadHash({ by: 2, note: 'counted' }),
          http_status: 200,
          outcome: 'APPLIED',
          result: { value: 2, held: false },
          reason: 'counted',
          created_at: CLOCK_INSTANT,
        },
      ]);
      const audit = await owner.query<Record<string, unknown>[]>(
        `SELECT operation_id, entity_type, action, before, after, created_at FROM wms.audit_events`,
      );
      expect(audit).toEqual([
        {
          operation_id: response.operationId,
          entity_type: 'probe',
          action: 'incremented',
          before: { value: 0 },
          after: { value: 2 },
          created_at: CLOCK_INSTANT,
        },
      ]);

      expect(await sqlState(runtime.query(`UPDATE wms.operations SET result = '{}'::jsonb`))).toBe('42501');
      expect(await sqlState(runtime.query('DELETE FROM wms.audit_events'))).toBe('42501');
      expect(await sqlState(owner.query(`UPDATE wms.operations SET outcome = 'HELD'`))).toBe('23001');
      expect(await sqlState(owner.query('DELETE FROM wms.audit_events'))).toBe('23001');

      // Replays and lookups append nothing.
      await command(tokens.worker, 'increment', 'p1', { by: 2, note: 'counted' }, key);
      await lookup(tokens.worker, key);
      expect(await history()).toEqual({ operations: 1, audit: 1 });
    });

    it.each([
      ['an unknown outcome', { outcome: 'DONE' }, '23514'],
      ['a hold recorded as 201', { outcome: 'HELD', status: 201 }, '23514'],
      ['a failure status', { status: 409 }, '23514'],
      ['a request hash that is not SHA-256 hex', { hash: 'hash' }, '23514'],
      ['an invalid command name', { command: 'Probe Increment' }, '23514'],
      ['no outcome', { outcome: null }, '23502'],
    ] as const)('rejects an operation record with %s', async (_label, override, state) => {
      const values = { outcome: 'APPLIED', status: 200, hash: '0'.repeat(64), command: 'probe.increment', ...override };
      const insert = runtime.query(
        `INSERT INTO wms.operations
           (warehouse_id, actor_user_id, idempotency_key, command, target, request_hash, http_status, outcome, result)
         VALUES ($1, $2, $3, $4, 'p1', $5, $6, $7, '{}'::jsonb)`,
        [fixtures.warehouseId, fixtures.workerId, randomUUID(), values.command, values.hash, values.status, values.outcome],
      );
      expect(await sqlState(insert)).toBe(state);
    });

    it("checks an audit event's operation reference at commit", async () => {
      const orphan = runtime.transaction(async (manager) => {
        await manager.query(
          `INSERT INTO wms.audit_events (operation_id, entity_type, entity_id, action) VALUES ($1, 'probe', $2, 'orphaned')`,
          [randomUUID(), randomUUID()],
        );
      });
      expect(await sqlState(orphan)).toBe('23503');
      expect(await history()).toEqual({ operations: 0, audit: 0 });
    });
  });
});
