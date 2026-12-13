import type { DataSource, QueryRunner } from 'typeorm';

/**
 * Concurrency helpers: interleavings are forced with real PostgreSQL row locks held on a separate
 * connection, and a barrier that waits until the database itself reports backends blocked on a
 * lock (pg_stat_activity). Polling only observes that state; no timer decides the ordering.
 */

export interface Tracked<T> {
  promise: Promise<T>;
  settled: () => boolean;
}

/** Starts observing a promise so a barrier can stop waiting once it has settled. */
export function track<T>(promise: PromiseLike<T>): Tracked<T> {
  let done = false;
  const observed = Promise.resolve(promise).finally(() => {
    done = true;
  });
  return { promise: observed, settled: () => done };
}

/** Opens a transaction on `owner` and runs `sql` in it, typically to take a row lock others wait behind. */
export async function holdLock(owner: DataSource, sql: string, params: unknown[]): Promise<QueryRunner> {
  const runner = owner.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  await runner.query(sql, params);
  return runner;
}

/** Ends a lock-holding transaction once; later calls (e.g. from `finally`) do nothing. */
export async function release(runner: QueryRunner, mode: 'commit' | 'rollback'): Promise<void> {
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
 * Resolves once at least `waiters` backends of the observer's role are waiting on a lock in this
 * database. Throws if any `unless` promise settles first (the code did not block as expected).
 */
export async function lockWaiters(observer: DataSource, waiters: number, unless: Tracked<unknown>[] = []): Promise<void> {
  for (let attempt = 0; attempt < 1_000; attempt++) {
    if (unless.some((pending) => pending.settled())) {
      throw new Error(`A request settled before ${waiters} backend(s) blocked on a lock`);
    }
    const [row] = await observer.query<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND usename = current_user AND wait_event_type = 'Lock'`,
    );
    if ((row?.n ?? 0) >= waiters) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${waiters} backend(s) to block on a lock`);
}
