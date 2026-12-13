import type { Express } from 'express';
import request, { type Response } from 'supertest';
import type { DataSource, QueryRunner } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDemoData, type SeedInput, type SeedResult } from '../../src/db/seed.js';
import { hashPassword } from '../../src/modules/auth/passwords.js';
import { buildApp, cookieHeader, login, sessionSetCookie, sessionToken } from '../helpers/app.js';
import { createTestDataSource, truncateAll } from '../helpers/database.js';
import { PASSWORDS, seedFixtures, type Fixtures } from '../helpers/fixtures.js';

/**
 * FOUNDATION-001-FIX-001 regression tests for the independent review findings F-01–F-03
 * (docs/reviews/FOUNDATION_001_REVIEW_CODEX.md), plus the lock-order rule of D-031.
 *
 * Interleavings are forced with real PostgreSQL row locks held by a separate connection.
 * Each step waits until the database itself reports the expected number of backends blocked
 * on a lock (pg_stat_activity); polling only observes that state, no timer decides ordering.
 */

const RESET_PASSWORDS = { manager: 'manager-reset-password', worker: 'worker-reset-password' } as const;

function resetInput(usernames: readonly ('manager' | 'worker')[]): SeedInput {
  return {
    warehouse: { code: 'DEMO', name: 'Demo Warehouse', timezone: 'Asia/Kolkata', currency: 'INR' },
    users: usernames.map((username) =>
      username === 'manager'
        ? { username, displayName: 'Test Manager', password: RESET_PASSWORDS.manager, role: 'MANAGER' as const }
        : { username, displayName: 'Test Worker', password: RESET_PASSWORDS.worker, role: 'WORKER' as const },
    ),
  };
}

interface Tracked<T> {
  promise: Promise<T>;
  settled: () => boolean;
}

/** Starts observing a promise so a barrier can stop waiting once it has settled. */
function track<T>(promise: PromiseLike<T>): Tracked<T> {
  let done = false;
  const observed = Promise.resolve(promise).finally(() => {
    done = true;
  });
  return { promise: observed, settled: () => done };
}

type SeedOutcome = { result: SeedResult; error?: undefined } | { result?: undefined; error: unknown };

function startReset(runtime: DataSource, input: SeedInput): Tracked<SeedOutcome> {
  return track(
    seedDemoData(runtime, input).then(
      (result): SeedOutcome => ({ result }),
      (error: unknown): SeedOutcome => ({ error }),
    ),
  );
}

describe('session issuance, replacement and credential reset under concurrency', () => {
  let runtime: DataSource;
  let owner: DataSource;
  /** Runtime-role connection that can see the runtime role's own backends in pg_stat_activity. */
  let observer: DataSource;
  let fixtures: Fixtures;
  let app: Express;

  beforeAll(async () => {
    runtime = createTestDataSource('runtime');
    owner = createTestDataSource('migrator');
    observer = createTestDataSource('runtime');
    await Promise.all([runtime.initialize(), owner.initialize(), observer.initialize()]);
  });
  afterAll(async () => {
    await Promise.all([runtime.destroy(), owner.destroy(), observer.destroy()]);
  });
  beforeEach(async () => {
    await truncateAll(owner);
    fixtures = await seedFixtures(runtime);
    app = buildApp(runtime);
  });

  const me = (token: string) => request(app).get('/api/v1/auth/me').set('Cookie', cookieHeader(token));
  const startLogin = (username: string, password: string, previousToken?: string): Tracked<Response> => {
    const req = login(app, username, password);
    if (previousToken) req.set('Cookie', cookieHeader(previousToken));
    return track(req.then((res) => res));
  };
  const liveSessions = async (userId: string) =>
    (
      await owner.query<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM wms.user_sessions
          WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()`,
        [userId],
      )
    )[0]?.n;
  const totalSessions = async () =>
    (await owner.query<{ n: number }[]>('SELECT count(*)::int AS n FROM wms.user_sessions'))[0]?.n;

  /** Opens a transaction on the owner connection and takes a row lock that later steps wait behind. */
  async function holdLock(sql: string, params: unknown[]): Promise<QueryRunner> {
    const runner = owner.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    await runner.query(sql, params);
    return runner;
  }
  /** Ends the lock-holding transaction once; later calls (e.g. from `finally`) do nothing. */
  async function release(runner: QueryRunner, mode: 'commit' | 'rollback'): Promise<void> {
    if (runner.isReleased) return;
    try {
      if (runner.isTransactionActive) {
        if (mode === 'commit') await runner.commitTransaction();
        else await runner.rollbackTransaction();
      }
    } finally {
      await runner.release();
    }
  }

  /**
   * Resolves 'blocked' once at least `waiters` runtime-role backends are waiting on a lock, or
   * 'settled' if `unless` settles first (e.g. code that does not take the expected lock at all).
   */
  async function barrier(waiters: number, unless?: Tracked<unknown>): Promise<'blocked' | 'settled'> {
    for (let attempt = 0; attempt < 1_000; attempt++) {
      if (unless?.settled()) return 'settled';
      const [row] = await observer.query<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND usename = current_user AND wait_event_type = 'Lock'`,
      );
      if ((row?.n ?? 0) >= waiters) return 'blocked';
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`Timed out waiting for ${waiters} backend(s) to block on a lock`);
  }

  describe('F-01: a credential reset and session issuance are serialized', () => {
    it('rejects credentials verified before a reset that commits ahead of issuance (review reproduction)', async () => {
      const newHash = await hashPassword(RESET_PASSWORDS.manager);
      const blocker = await holdLock('SELECT id FROM wms.users WHERE id = $1 FOR UPDATE', [fixtures.managerId]);
      let pending: Tracked<Response>;
      try {
        pending = startLogin('manager', PASSWORDS.manager);
        // The old password is verified, then issuance waits behind the user-row lock.
        expect(await barrier(1, pending)).toBe('blocked');
        await blocker.query('UPDATE wms.users SET password_hash = $1, updated_at = now() WHERE id = $2', [
          newHash,
          fixtures.managerId,
        ]);
        await blocker.query(
          `UPDATE wms.user_sessions SET revoked_at = statement_timestamp()
            WHERE user_id = $1 AND revoked_at IS NULL`,
          [fixtures.managerId],
        );
        await release(blocker, 'commit');
      } finally {
        await release(blocker, 'rollback');
      }

      const res = await pending.promise;
      expect(res.status).toBe(401);
      expect(sessionSetCookie(res)).toBeUndefined();
      expect(await liveSessions(fixtures.managerId)).toBe(0);
      expect((await login(app, 'manager', PASSWORDS.manager)).status).toBe(401);
      expect((await login(app, 'manager', RESET_PASSWORDS.manager)).status).toBe(200);
    });

    it('an old-password login waiting behind the production seed reset fails once the reset commits', async () => {
      const original = sessionToken(await login(app, 'manager', PASSWORDS.manager));
      // Pause the reset after it has locked the manager row: it waits to revoke this session.
      const blocker = await holdLock('SELECT id FROM wms.user_sessions WHERE user_id = $1 FOR UPDATE', [
        fixtures.managerId,
      ]);
      let reset: Tracked<SeedOutcome>;
      let pending: Tracked<Response>;
      try {
        reset = startReset(runtime, resetInput(['manager']));
        expect(await barrier(1, reset)).toBe('blocked');
        // The reset's new hash is uncommitted, so this login verifies the old password, then must wait.
        pending = startLogin('manager', PASSWORDS.manager);
        expect(await barrier(2, pending)).toBe('blocked');
      } finally {
        await release(blocker, 'rollback');
      }

      expect((await reset.promise).error).toBeUndefined();
      const res = await pending.promise;
      expect(res.status).toBe(401);
      expect(sessionSetCookie(res)).toBeUndefined();
      expect(await liveSessions(fixtures.managerId)).toBe(0);
      expect((await me(original)).status).toBe(401);
      expect((await login(app, 'manager', RESET_PASSWORDS.manager)).status).toBe(200);
    });
  });

  describe('F-02: browser-session replacement is atomic', () => {
    it('a failed revocation of the previous session leaves only the original session (review reproduction)', async () => {
      const original = sessionToken(await login(app, 'manager', PASSWORDS.manager));
      await owner.query(`CREATE FUNCTION wms.fix001_reject_session_update() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'FIX-001 test: injected session revocation failure'; END $$`);
      await owner.query(`CREATE TRIGGER fix001_reject_session_update BEFORE UPDATE ON wms.user_sessions
        FOR EACH ROW EXECUTE FUNCTION wms.fix001_reject_session_update()`);
      let res: Response;
      try {
        res = await login(app, 'manager', PASSWORDS.manager).set('Cookie', cookieHeader(original));
      } finally {
        await owner.query('DROP TRIGGER fix001_reject_session_update ON wms.user_sessions');
        await owner.query('DROP FUNCTION wms.fix001_reject_session_update()');
      }

      expect(res.status).toBe(500);
      expect(sessionSetCookie(res)).toBeUndefined();
      expect(await totalSessions()).toBe(1);
      expect((await me(original)).status).toBe(200);
    });

    it('a failure while building the response body commits nothing and sets no cookie', async () => {
      const original = sessionToken(await login(app, 'manager', PASSWORDS.manager));
      // The memberships read for the response body fails (42501) after the session writes.
      await owner.query('REVOKE SELECT ON wms.warehouse_memberships FROM wms_runtime');
      let res: Response;
      try {
        res = await login(app, 'manager', PASSWORDS.manager).set('Cookie', cookieHeader(original));
      } finally {
        await owner.query('GRANT SELECT ON wms.warehouse_memberships TO wms_runtime');
      }

      expect(res.status).toBe(500);
      expect(sessionSetCookie(res)).toBeUndefined();
      expect(await totalSessions()).toBe(1);
      expect((await me(original)).status).toBe(200);
    });
  });

  describe('F-03: reset revocation uses the time the revocation runs', () => {
    it('a reset that waited for a lock commits and revokes a session issued meanwhile (review reproduction)', async () => {
      const blocker = await holdLock('SELECT id FROM wms.warehouses WHERE id = $1 FOR UPDATE', [fixtures.warehouseId]);
      let reset: Tracked<SeedOutcome>;
      let issued: Response;
      try {
        reset = startReset(runtime, resetInput(['manager']));
        expect(await barrier(1, reset)).toBe('blocked');
        // Created after the reset transaction began, before it reaches the user rows.
        issued = await login(app, 'manager', PASSWORDS.manager);
        expect(issued.status).toBe(200);
        await release(blocker, 'commit');
      } finally {
        await release(blocker, 'rollback');
      }

      const outcome = await reset.promise;
      expect(outcome.error).toBeUndefined();
      expect((await me(sessionToken(issued))).status).toBe(401);
      const [row] = await owner.query<{ ordered: boolean }[]>(
        `SELECT bool_and(revoked_at >= created_at) AS ordered FROM wms.user_sessions WHERE user_id = $1`,
        [fixtures.managerId],
      );
      expect(row?.ordered).toBe(true);
      expect((await login(app, 'manager', RESET_PASSWORDS.manager)).status).toBe(200);
    });
  });

  describe('D-031 lock order', () => {
    it('replacing another user’s session during a multi-user reset completes without deadlock', async () => {
      const managerToken = sessionToken(await login(app, 'manager', PASSWORDS.manager));
      const blocker = await holdLock('SELECT id FROM wms.users WHERE id = $1 FOR UPDATE', [fixtures.workerId]);
      let pending: Tracked<Response>;
      let reset: Tracked<SeedOutcome>;
      try {
        // The worker signs in from the browser that holds the manager's session: issuance waits first...
        pending = startLogin('worker', PASSWORDS.worker, managerToken);
        expect(await barrier(1, pending)).toBe('blocked');
        // ...then a reset of both users queues behind it on the worker row.
        reset = startReset(runtime, resetInput(['manager', 'worker']));
        expect(await barrier(2, reset)).toBe('blocked');
      } finally {
        await release(blocker, 'rollback');
      }

      const [res, outcome] = await Promise.all([pending.promise, reset.promise]);
      expect(outcome.error).toBeUndefined();
      expect(res.status).toBe(200);
      // The reset ran after the issuance, so it revoked the new session as well as the replaced one.
      expect((await me(managerToken)).status).toBe(401);
      expect((await me(sessionToken(res))).status).toBe(401);
      expect(await liveSessions(fixtures.managerId)).toBe(0);
      expect(await liveSessions(fixtures.workerId)).toBe(0);
    });
  });
});
