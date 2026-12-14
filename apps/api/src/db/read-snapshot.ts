import type { DataSource, EntityManager } from 'typeorm';

/**
 * Runs a multi-statement read in one REPEATABLE READ, READ ONLY transaction (ARCHITECTURE §4:
 * "Reads one SQL statement or read-only repeatable-read snapshot; no mutation"). Every query in
 * `read` sees the same committed state, so derived views (stock, claims, commitments, pages and
 * their totals) are mutually consistent even while commands commit. Any write fails (25006).
 */
export function readSnapshot<T>(dataSource: DataSource, read: (manager: EntityManager) => Promise<T>): Promise<T> {
  return dataSource.transaction('REPEATABLE READ', async (manager) => {
    await manager.query('SET TRANSACTION READ ONLY');
    return read(manager);
  });
}
