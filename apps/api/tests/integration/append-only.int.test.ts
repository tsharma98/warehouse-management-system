import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDataSource, truncateAll } from '../helpers/database.js';
import { seedFixtures, type Fixtures } from '../helpers/fixtures.js';

/** SQLSTATE of a failed query (TypeORM copies the driver error fields onto QueryFailedError). */
async function sqlState(query: Promise<unknown>): Promise<string | undefined> {
  try {
    await query;
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return undefined;
}

const INSUFFICIENT_PRIVILEGE = '42501';
const RESTRICT_VIOLATION = '23001';

describe('append-only history and runtime privileges', () => {
  let runtime: DataSource;
  let owner: DataSource;
  let fixtures: Fixtures;
  let operationId: string;

  beforeAll(async () => {
    runtime = createTestDataSource('runtime');
    owner = createTestDataSource('migrator');
    await Promise.all([runtime.initialize(), owner.initialize()]);
  });
  afterAll(async () => {
    await Promise.all([runtime.destroy(), owner.destroy()]);
  });
  beforeEach(async () => {
    await truncateAll(owner);
    fixtures = await seedFixtures(runtime);
    operationId = randomUUID();
    // The runtime role can append history.
    await runtime.query(
      `INSERT INTO wms.operations
         (id, warehouse_id, actor_user_id, idempotency_key, command, target, request_hash, http_status, outcome, result)
       VALUES ($1, $2, $3, $4, 'test.command', 'test-target', repeat('0', 64), 200, 'APPLIED', '{}'::jsonb)`,
      [operationId, fixtures.warehouseId, fixtures.managerId, randomUUID()],
    );
    await runtime.query(
      `INSERT INTO wms.audit_events (operation_id, entity_type, entity_id, action, after)
       VALUES ($1, 'test-entity', $2, 'created', '{"v":1}'::jsonb)`,
      [operationId, randomUUID()],
    );
  });

  it('runtime role can read appended history', async () => {
    const rows = await runtime.query<{ action: string }[]>('SELECT action FROM wms.audit_events');
    expect(rows).toEqual([{ action: 'created' }]);
  });

  it.each([
    ['UPDATE operations', `UPDATE wms.operations SET reason = 'rewritten'`],
    ['DELETE operations', 'DELETE FROM wms.operations'],
    ['UPDATE audit_events', `UPDATE wms.audit_events SET action = 'rewritten'`],
    ['DELETE audit_events', 'DELETE FROM wms.audit_events'],
    ['TRUNCATE audit_events', 'TRUNCATE wms.audit_events'],
  ])('runtime role is denied: %s', async (_label, sql) => {
    expect(await sqlState(runtime.query(sql))).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it.each([
    ['UPDATE operations', `UPDATE wms.operations SET reason = 'rewritten'`],
    ['DELETE audit_events', 'DELETE FROM wms.audit_events'],
  ])('the append-only trigger rejects %s even for the owner role', async (_label, sql) => {
    expect(await sqlState(owner.query(sql))).toBe(RESTRICT_VIOLATION);
    const [row] = await owner.query<{ n: number }[]>('SELECT count(*)::int AS n FROM wms.audit_events');
    expect(row?.n).toBe(1);
  });

  it.each([
    ['DELETE users', 'DELETE FROM wms.users'],
    ['DELETE sessions', 'DELETE FROM wms.user_sessions'],
    ['CREATE TABLE', 'CREATE TABLE wms.intruder (id int)'],
    ['DISABLE TRIGGER', 'ALTER TABLE wms.audit_events DISABLE TRIGGER audit_events_append_only'],
    ['DROP TABLE', 'DROP TABLE wms.audit_events'],
  ])('runtime role cannot %s', async (_label, sql) => {
    expect(await sqlState(runtime.query(sql))).toBe(INSUFFICIENT_PRIVILEGE);
  });
});
