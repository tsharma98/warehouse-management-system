import { randomUUID } from 'node:crypto';
import { commandResponseSchema, confirmTaskResultSchema, type ConfirmTaskRequest } from '@wms/contracts';
import type { Response } from 'supertest';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDataSource } from '../../src/db/data-source.js';
import { removeStock } from '../../src/modules/inventory/ledger.js';
import { createException, resolveException } from '../../src/modules/tasks/exception.repository.js';
import { cookieHeader, errorOf, ORIGIN } from '../helpers/app.js';
import { createTestDataSource, isolatedTestUrl } from '../helpers/database.js';
import { acceptAll, inboundApi, INBOUND_INVARIANTS, loadOf, receiveInFull, setupInboundWorld, type InboundWorld } from '../helpers/inbound.js';
import { expectInventoryInvariants } from '../helpers/inventory-oracle.js';
import { runTestCommand } from '../helpers/inventory.js';
import { holdLock, lockWaiters, release, track } from '../helpers/locks.js';

/**
 * INBOUND safety properties against real PostgreSQL: server-side authorization by role, warehouse
 * and assignment (AT-15), idempotent retries and conflicting replays (AT-02, AT-14), identifier
 * validation without mutation (AT-17), rollback of a failure midway (AT-16), and concurrent
 * capacity, weight and quantity races forced on the warehouse lock (AT-05, AT-23).
 */
describe('inbound safety', () => {
  let runtime: DataSource;
  let owner: DataSource;
  let observer: DataSource;
  let w: InboundWorld;

  beforeAll(async () => {
    runtime = createDataSource({ url: isolatedTestUrl('TEST_DATABASE_URL'), ssl: false, poolMax: 10 }, 'wms-test-inbound-safety');
    owner = createTestDataSource('migrator');
    observer = createTestDataSource('runtime');
    await Promise.all([runtime.initialize(), owner.initialize(), observer.initialize()]);
  });
  afterAll(async () => {
    await Promise.all([runtime.destroy(), owner.destroy(), observer.destroy()]);
  });
  beforeEach(async () => {
    w = await setupInboundWorld(runtime, owner);
  });

  const expectInvariants = () => expectInventoryInvariants(owner, INBOUND_INVARIANTS);
  const count = async (table: string) => (await owner.query<{ n: number }[]>(`SELECT count(*)::int AS n FROM wms.${table}`))[0]!.n;
  /** Row counts of everything a command can write, plus the version sum of mutable rows. */
  const footprint = async () => ({
    operations: await count('operations'),
    audit: await count('audit_events'),
    movements: await count('inventory_movements'),
    balances: await count('inventory_balances'),
    lots: await count('lots'),
    tasks: await count('tasks'),
    exceptions: await count('exceptions'),
    versions: (
      await owner.query<{ v: number }[]>(
        `SELECT (SELECT coalesce(sum(version), 0) FROM wms.tasks) + (SELECT coalesce(sum(version), 0) FROM wms.inbound_lines)
              + (SELECT coalesce(sum(version), 0) FROM wms.inventory_balances) AS v`,
      )
    )[0]!.v,
  });
  /** An open expectation for MILK assigned to the worker, with its receipt task started. */
  async function startedReceipt(expected = 20, assignee: string | null = w.fixtures.workerId) {
    const order = await w.mgr.order({
      code: `IN-${randomUUID().slice(0, 8).toUpperCase()}`,
      expectedDate: '2026-12-15',
      receivingLocationId: w.rcv.id,
      lines: [{ skuId: w.milk.id, expectedQuantity: expected }],
      receiptAssigneeUserId: assignee,
    });
    const taskId = (await w.mgr.detail(order.id)).lines[0]!.receiptTaskId;
    if (assignee === w.fixtures.workerId) await w.wrk.startTask(taskId);
    return { orderId: order.id, taskId };
  }
  const receipt = (quantity: number, batchCode = 'B1'): ConfirmTaskRequest => ({
    type: 'RECEIPT',
    quantity,
    locationScan: 'RCV-1',
    skuScan: 'MILK',
    batchCode,
    expiryDate: '2027-01-10',
  });

  /**
   * Starts `requests` while the DEMO warehouse row is locked, waits until PostgreSQL reports all of
   * them blocked behind it, then releases: they run strictly one after another on the warehouse lock.
   */
  async function race(requests: (() => PromiseLike<Response>)[]): Promise<Response[]> {
    const lock = await holdLock(owner, `SELECT id FROM wms.warehouses WHERE id = $1 FOR UPDATE`, [w.fixtures.warehouseId]);
    try {
      const pending = requests.map((send) => track(send()));
      await lockWaiters(observer, requests.length, pending);
      await release(lock, 'commit');
      return await Promise.all(pending.map((p) => p.promise));
    } finally {
      await release(lock, 'rollback');
    }
  }
  const outcomes = (responses: Response[]) =>
    responses.map((res) => (res.status < 300 ? String(res.status) : `${res.status} ${errorOf(res).code}`)).sort();

  // ---------------------------------------------------------------- authorization
  describe('authorization (AT-15, NFR-004)', () => {
    it('workers cannot run manager commands or read manager views; nothing is written', async () => {
      const { orderId, taskId } = await startedReceipt();
      const received = await w.wrk.confirmTask(taskId, receipt(5));
      const balanceId = (await owner.query<{ id: string }[]>(`SELECT destination_balance_id AS id FROM wms.inventory_movements WHERE id = $1`, [received.movementIds[0]]))[0]!.id;
      const before = await footprint();
      const attempts: [string, Response][] = [
        ['create order', await w.wrk.createOrder({ code: 'IN-W', expectedDate: '2026-12-15', receivingLocationId: w.rcv.id, lines: [{ skuId: w.rice.id, expectedQuantity: 1 }], receiptAssigneeUserId: null })],
        ['close order', await w.wrk.closeOrder(orderId, 'no')],
        ['qc task', await w.wrk.createQcTask({ sourceBalanceId: balanceId, quantity: 1, assigneeUserId: null })],
        ['putaway task', await w.wrk.createPutawayTask({ sourceBalanceId: balanceId, quantity: 1, destinationLocationId: w.cold1.id, assigneeUserId: null })],
        ['remove stock', await w.wrk.removeStock(balanceId, 1, 'no')],
        ['assign', await w.wrk.assign(taskId, w.worker2Id)],
        ['cancel', await w.wrk.cancel(taskId, 'no')],
        ['close short', await w.wrk.closeShort(taskId, 'no')],
      ];
      for (const [name, res] of attempts) expect([name, res.status, errorOf(res).code]).toEqual([name, 403, 'FORBIDDEN']);
      // Exception commands: an exception the worker could see in the UI does not change that.
      const unid = await w.mgr.unexpected(orderId, { disposition: 'UNIDENTIFIED', quantity: 2, identifiers: [], description: 'box' });
      const exceptionAttempts = [
        await w.wrk.identify(unid.id, { skuId: w.rice.id, batchCode: null, expiryDate: null, quantity: 1 }),
        await w.wrk.removeUnidentified(unid.id, 1, 'no'),
        await w.wrk.resolve(unid.id, 'ACKNOWLEDGED', 'no'),
      ];
      for (const res of exceptionAttempts) expect([res.status, errorOf(res).code]).toEqual([403, 'FORBIDDEN']);
      for (const path of ['/inbound-orders', `/inbound-orders/${orderId}`, '/exceptions', `/exceptions/${unid.id}`, '/tasks/assignees', `/inbound/putaway-destinations?balanceId=${balanceId}&quantity=1`]) {
        expect([path, (await w.wrk.get(path)).status]).toEqual([path, 403]);
      }
      const after = await footprint();
      expect(after).toEqual({ ...before, operations: before.operations + 1, audit: after.audit, exceptions: before.exceptions + 1 });
      await expectInvariants();
    });

    it('task execution is limited to its assignee; other workers do not even see the task', async () => {
      const { taskId } = await startedReceipt();
      // Another worker: 404 on read, 403 on every execution command; not in their queue.
      expect((await w.wrk2.get(`/tasks/${taskId}`)).status).toBe(404);
      expect((await w.wrk2.tasks()).items).toEqual([]);
      for (const res of [await w.wrk2.start(taskId), await w.wrk2.confirm(taskId, receipt(1)), await w.wrk2.reportException(taskId, 'x')]) {
        expect([res.status, errorOf(res).code]).toEqual([403, 'FORBIDDEN']);
      }
      // The manager reads every task but is not the assignee either.
      expect((await w.mgr.get(`/tasks/${taskId}`)).status).toBe(200);
      expect(errorOf(await w.mgr.confirm(taskId, receipt(1))).code).toBe('FORBIDDEN');

      // An unassigned task cannot be started by anyone; once assigned (managers may self-assign) it can.
      const unassigned = await startedReceipt(5, null);
      expect(errorOf(await w.wrk.start(unassigned.taskId)).code).toBe('FORBIDDEN');
      expect((await w.mgr.assign(unassigned.taskId, w.fixtures.managerId)).status).toBe(200);
      expect((await w.mgr.start(unassigned.taskId)).status).toBe(200);
      // Reassignment is only before start; inactive members cannot be assigned.
      expect(errorOf(await w.mgr.assign(unassigned.taskId, w.fixtures.workerId)).code).toBe('INVALID_TRANSITION');
      const other = await startedReceipt(5, null);
      expect(errorOf(await w.mgr.assign(other.taskId, w.fixtures.otherManagerId)).code).toBe('VALIDATION_FAILED');
      await owner.query(`UPDATE wms.warehouse_memberships SET active = false WHERE user_id = $1`, [w.worker2Id]);
      expect(errorOf(await w.mgr.assign(other.taskId, w.worker2Id)).code).toBe('VALIDATION_FAILED');
      await expectInvariants();
    });

    it('a worker deactivated after assignment loses access at once; another warehouse sees nothing', async () => {
      const { taskId, orderId } = await startedReceipt();
      // Another warehouse's manager: not a DEMO member (403) and DEMO ids are not visible from OTHER (404).
      const outsider = inboundApi(w.app, w.fixtures.warehouseId, w.otherManager.token);
      expect((await outsider.get('/inbound-orders')).status).toBe(403);
      expect((await outsider.createOrder({ code: 'IN-O', expectedDate: '2026-12-15', receivingLocationId: w.rcv.id, lines: [{ skuId: w.rice.id, expectedQuantity: 1 }], receiptAssigneeUserId: null })).status).toBe(403);
      const otherSide = inboundApi(w.app, w.fixtures.otherWarehouseId, w.otherManager.token);
      expect((await otherSide.get(`/tasks/${taskId}`)).status).toBe(404);
      expect((await otherSide.get(`/inbound-orders/${orderId}`)).status).toBe(404);
      expect(errorOf(await otherSide.closeOrder(orderId, 'x')).code).toBe('NOT_FOUND');
      expect(errorOf(await otherSide.cancel(taskId, 'x')).code).toBe('NOT_FOUND');

      await owner.query(`UPDATE wms.warehouse_memberships SET active = false WHERE user_id = $1`, [w.fixtures.workerId]);
      expect((await w.wrk.confirm(taskId, receipt(1))).status).toBe(403);
      expect(await count('inventory_movements')).toBe(0);
    });

    it('every inbound mutation is attributable: operation actor, command, target, reason and audit rows', async () => {
      const { orderId, taskId } = await startedReceipt(10);
      await w.wrk.confirmTask(taskId, receipt(4));
      await w.wrk.reportException(taskId, 'Rest missing', 4);
      await w.mgr.closeOrder(orderId, 'Supplier short');
      const rows = await owner.query<{ command: string; actor: string; target: string; reason: string | null; audits: string[] }[]>(
        `SELECT o.command, u.username AS actor, o.target, o.reason,
                array_agg(a.action ORDER BY a.action) FILTER (WHERE a.id IS NOT NULL) AS audits
           FROM wms.operations o JOIN wms.users u ON u.id = o.actor_user_id
           LEFT JOIN wms.audit_events a ON a.operation_id = o.id
          WHERE o.command LIKE 'inbound.%' OR o.command LIKE 'task.%'
          GROUP BY o.id, o.command, u.username, o.target, o.reason ORDER BY o.command`,
      );
      // Business time is the fixed test clock, so rows are compared in command order.
      expect(rows).toEqual([
        {
          command: 'inbound.close',
          actor: 'manager',
          target: orderId,
          reason: 'Supplier short',
          audits: ['exception.resolve', 'inbound.close', 'task.close-short'],
        },
        { command: 'inbound.create', actor: 'manager', target: 'inbound-orders', reason: null, audits: ['inbound.create', 'task.create'] },
        { command: 'task.confirm', actor: 'worker', target: taskId, reason: null, audits: ['task.confirm'] },
        { command: 'task.report-exception', actor: 'worker', target: taskId, reason: 'Rest missing', audits: ['exception.create', 'task.report-exception'] },
        { command: 'task.start', actor: 'worker', target: taskId, reason: null, audits: ['task.start'] },
      ]);
    });
  });

  // ---------------------------------------------------------------- idempotency
  describe('idempotency (AT-02, AT-14)', () => {
    it('AT-02: a retried receipt confirmation adds once and replays the original result, even after the task moved on', async () => {
      const { taskId } = await startedReceipt(10);
      const key = randomUUID();
      const first = await w.wrk.confirm(taskId, receipt(6), key);
      const retry = await w.wrk.confirm(taskId, receipt(6), key);
      expect(first.status).toBe(200);
      expect(retry.status).toBe(200);
      const [a, b] = [commandResponseSchema.parse(first.body), commandResponseSchema.parse(retry.body)];
      expect([a.replayed, b.replayed]).toEqual([false, true]);
      expect(b.result).toEqual(a.result);
      expect(await count('inventory_movements')).toBe(1);
      expect(await count('lots')).toBe(1);

      // Complete the task, then the old retry still replays (not "task completed").
      await w.wrk.confirmTask(taskId, receipt(4));
      const late = await w.wrk.confirm(taskId, receipt(6), key);
      expect(commandResponseSchema.parse(late.body)).toMatchObject({ replayed: true, operationId: a.operationId });
      expect(confirmTaskResultSchema.parse(commandResponseSchema.parse(late.body).result).task.confirmed).toBe(6);
      // The recovery read returns the stored outcome for the key.
      const status = await w.wrk.get(`/operations/${key}`);
      expect(commandResponseSchema.parse(status.body)).toMatchObject({ operationId: a.operationId, command: 'task.confirm', replayed: true });
      expect(await count('inventory_movements')).toBe(2);
      await expectInvariants();
    });

    it('AT-02: the same confirmation sent twice concurrently applies once', async () => {
      const { taskId } = await startedReceipt(10);
      const key = randomUUID();
      const responses = await race([() => w.wrk.confirm(taskId, receipt(7), key), () => w.wrk.confirm(taskId, receipt(7), key)]);
      expect(outcomes(responses)).toEqual(['200', '200']);
      expect(responses.map((res) => commandResponseSchema.parse(res.body).replayed).sort()).toEqual([false, true]);
      expect(await count('inventory_movements')).toBe(1);
      expect((await w.mgr.task(taskId)).confirmed).toBe(7);
      await expectInvariants();
    });

    it('AT-14: the same key with a different payload or target is rejected without effect', async () => {
      const { taskId } = await startedReceipt(10);
      const other = await startedReceipt(10);
      const key = randomUUID();
      expect((await w.wrk.confirm(taskId, receipt(3), key)).status).toBe(200);
      const before = await footprint();
      for (const res of [await w.wrk.confirm(taskId, receipt(4), key), await w.wrk.confirm(other.taskId, receipt(3), key), await w.wrk.reportException(taskId, 'x', null, key)]) {
        expect([res.status, errorOf(res).code]).toEqual([409, 'IDEMPOTENCY_CONFLICT']);
      }
      expect(await footprint()).toEqual(before);

      // Creation commands are idempotent too.
      const orderKey = randomUUID();
      const body = { code: 'IN-IDEM', expectedDate: '2026-12-15', receivingLocationId: w.rcv.id, lines: [{ skuId: w.rice.id, expectedQuantity: 3 }], receiptAssigneeUserId: null };
      expect((await w.mgr.createOrder(body, orderKey)).status).toBe(201);
      expect((await w.mgr.createOrder(body, orderKey)).status).toBe(201);
      expect(errorOf(await w.mgr.createOrder({ ...body, code: 'IN-IDEM-2' }, orderKey)).code).toBe('IDEMPOTENCY_CONFLICT');
      expect(await count('inbound_orders')).toBe(3);
      await expectInvariants();
    });
  });

  // ---------------------------------------------------------------- identifiers
  it('AT-17: wrong location, SKU or batch scans are rejected at receipt, QC and putaway without any mutation', async () => {
    const { taskId } = await startedReceipt(20);
    const before = await footprint();
    const wrongReceipt: [Partial<ConfirmTaskRequest>, string][] = [
      [{ locationScan: 'C-1' }, 'location'],
      [{ locationScan: 'NOWHERE' }, 'location'],
      [{ skuScan: 'RICE' }, 'sku'],
      [{ skuScan: '0000000000000' }, 'sku'],
    ];
    for (const [change, field] of wrongReceipt) {
      const res = await w.wrk.confirm(taskId, { ...receipt(5), ...change } as ConfirmTaskRequest);
      expect([res.status, errorOf(res).code, (errorOf(res).details as { field?: string })?.field]).toEqual([409, 'IDENTITY_MISMATCH', field]);
    }
    expect(await footprint()).toEqual(before);

    const received = await receiveInFull(w, owner, { skuId: w.milk.id, skuScan: 'MILK', quantity: 10, batchCode: 'B5', expiryDate: '2027-01-10' });
    const qc = await w.mgr.qcTask(received.balanceId, 10, w.fixtures.workerId);
    await w.wrk.startTask(qc.id);
    const qcBefore = await footprint();
    const badQc = await w.wrk.confirm(qc.id, { type: 'QC', locationScan: 'RCV-1', skuScan: 'MILK', batchScan: 'B1', accepted: 10, held: 0, rejected: 0 });
    expect(errorOf(badQc).code).toBe('IDENTITY_MISMATCH');
    const noBatch = await w.wrk.confirm(qc.id, { type: 'QC', locationScan: 'RCV-1', skuScan: 'MILK', batchScan: null, accepted: 10, held: 0, rejected: 0 });
    expect(errorOf(noBatch).code).toBe('IDENTITY_MISMATCH');
    // A confirmation of the wrong task type is a validation error, not a mutation.
    expect((await w.wrk.confirm(qc.id, receipt(1))).status).toBe(400);
    expect(await footprint()).toEqual(qcBefore);

    const accepted = await (async () => {
      const done = await w.wrk.confirmTask(qc.id, { type: 'QC', locationScan: 'RCV-1', skuScan: 'MILK', batchScan: 'b5', accepted: 10, held: 0, rejected: 0 });
      return (await owner.query<{ id: string }[]>(`SELECT destination_balance_id AS id FROM wms.inventory_movements WHERE id = $1`, [done.movementIds[0]]))[0]!.id;
    })();
    const put = await w.mgr.putawayTask(accepted, 10, w.cold1.id, w.fixtures.workerId);
    await w.wrk.startTask(put.id);
    const putBefore = await footprint();
    const good = { type: 'PUTAWAY' as const, quantity: 10, sourceLocationScan: 'RCV-1', skuScan: 'MILK', batchScan: 'B5', destinationLocationScan: 'C-1' };
    for (const change of [{ sourceLocationScan: 'C-1' }, { skuScan: 'RICE' }, { batchScan: 'B6' }, { destinationLocationScan: 'C-2' }, { quantity: 11 }]) {
      const res = await w.wrk.confirm(put.id, { ...good, ...change });
      expect(res.status).toBe(409);
    }
    expect(await footprint()).toEqual(putBefore);
    expect((await w.wrk.confirm(put.id, good)).status).toBe(200);
    await expectInvariants();
  });

  // Shared-contract fixtures reproduce RESERVE-ADJUST's retained started claims/source freeze
  // without importing that branch or changing its database.
  async function sourceTask(type: 'QC' | 'PUTAWAY') {
    const received = await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: 'RICE', quantity: 10 });
    const balanceId = type === 'QC' ? received.balanceId : await acceptAll(w, owner, received.balanceId, 10, 'RICE', null);
    const task = type === 'QC'
      ? await w.mgr.qcTask(balanceId, 10, w.fixtures.workerId)
      : await w.mgr.putawayTask(balanceId, 10, w.ambient.id, w.fixtures.workerId);
    const confirmation: ConfirmTaskRequest = type === 'QC'
      ? { type, locationScan: 'RCV-1', skuScan: 'RICE', batchScan: null, accepted: 1, held: 0, rejected: 0 }
      : { type, sourceLocationScan: 'RCV-1', destinationLocationScan: 'A-1', skuScan: 'RICE', batchScan: null, quantity: 1 };
    return { balanceId, task, confirmation };
  }

  it.each(['QC', 'PUTAWAY'] as const)('%s rechecks source freezes at creation, start and confirmation', async (type) => {
    const { balanceId, task, confirmation } = await sourceTask(type);
    let exceptionId = '';
    await runTestCommand(w.runner, w.fixtures.warehouseId, w.manager, async (ctx) => {
      exceptionId = await createException(ctx, { type: 'ADJUSTMENT_RECONCILIATION', balanceId, observed: { reason: 'Verify source' } });
    });
    const before = await footprint();
    expect(errorOf(await w.wrk.start(task.id)).code).toBe('INVALID_TRANSITION');
    const another = type === 'QC'
      ? await w.mgr.createQcTask({ sourceBalanceId: balanceId, quantity: 1, assigneeUserId: null })
      : await w.mgr.createPutawayTask({ sourceBalanceId: balanceId, quantity: 1, destinationLocationId: w.ambient.id, assigneeUserId: null });
    expect(errorOf(another).code).toBe('INVALID_TRANSITION');
    expect(await footprint()).toEqual(before);
    await runTestCommand(w.runner, w.fixtures.warehouseId, w.manager, (ctx) => resolveException(ctx, exceptionId, { reason: 'Verified' }));
    await w.wrk.startTask(task.id);
    await runTestCommand(w.runner, w.fixtures.warehouseId, w.manager, async (ctx) => {
      await createException(ctx, { type: 'ADJUSTMENT_RECONCILIATION', balanceId, observed: { reason: 'Recount' } });
    });
    const started = await footprint();
    expect(errorOf(await w.wrk.confirm(task.id, confirmation)).code).toBe('INVALID_TRANSITION');
    expect(await footprint()).toEqual(started);
    expect((await w.mgr.task(task.id)).remaining).toBe(10);
    if (type === 'PUTAWAY') expect((await loadOf(w, w.ambient.id)).pendingIncomingUnits).toBe(10);
    await expectInvariants();
  });

  it.each(['QC', 'PUTAWAY'] as const)('%s rejects a source blocked after start without changing custody or claims', async (type) => {
    const { task, confirmation } = await sourceTask(type);
    await w.wrk.startTask(task.id);
    await owner.query('UPDATE wms.locations SET blocked = true WHERE id = $1', [w.rcv.id]);
    const before = await footprint();
    expect(errorOf(await w.wrk.confirm(task.id, confirmation)).code).toBe('LOCATION_UNAVAILABLE');
    expect(await footprint()).toEqual(before);
    await expectInvariants();
  });

  it('adjustment-invalidated OPEN work cannot start; frozen started work closes short before the adjustment freeze is cleared', async () => {
    const { balanceId, task, confirmation } = await sourceTask('PUTAWAY');
    // RESERVE-ADJUST cancels unsupported OPEN claims; normal execution must read that status.
    await owner.query("UPDATE wms.tasks SET status = 'CANCELLED', version = version + 1 WHERE id = $1", [task.id]);
    expect(errorOf(await w.wrk.start(task.id)).code).toBe('INVALID_TRANSITION');
    const replacement = await w.mgr.putawayTask(balanceId, 10, w.ambient.id, w.fixtures.workerId);
    await w.wrk.startTask(replacement.id);
    let freezeId = '';
    await runTestCommand(w.runner, w.fixtures.warehouseId, w.manager, async (ctx) => {
      await removeStock(ctx, { type: 'ADJUSTMENT_LOSS', fromBalanceId: balanceId, quantity: 4 });
      freezeId = await createException(ctx, { type: 'ADJUSTMENT_RECONCILIATION', balanceId, observed: { reason: 'Actual loss; started claim retained' } });
    });
    const before = await footprint();
    expect(errorOf(await w.wrk.confirm(replacement.id, confirmation)).code).toBe('INVALID_TRANSITION');
    expect(await footprint()).toEqual(before);
    expect((await loadOf(w, w.ambient.id)).pendingIncomingUnits).toBe(10);
    await w.wrk.reportException(replacement.id, 'No movement occurred; six remain at source', 6);
    expect((await w.mgr.closeShort(replacement.id, 'Verified goods remain at receiving; recreate work after recount')).status).toBe(200);
    expect((await loadOf(w, w.ambient.id)).pendingIncomingUnits).toBe(0);
    expect(await owner.query('SELECT quantity FROM wms.inventory_balances WHERE id = $1', [balanceId])).toEqual([{ quantity: 6 }]);
    // Task resolution leaves the adjustment-owned freeze open for its own reconciliation endpoint.
    expect(await owner.query('SELECT status FROM wms.exceptions WHERE id = $1', [freezeId])).toEqual([{ status: 'OPEN' }]);
    await runTestCommand(w.runner, w.fixtures.warehouseId, w.manager, (ctx) => resolveException(ctx, freezeId, { observedQuantity: 6, reason: 'Recount matches; claims resolved' }));
    const next = await w.mgr.putawayTask(balanceId, 6, w.ambient.id, w.fixtures.workerId);
    await w.wrk.startTask(next.id);
    await w.wrk.confirmTask(next.id, { ...confirmation, type: 'PUTAWAY', quantity: 6 } as ConfirmTaskRequest);
    expect((await loadOf(w, w.ambient.id))).toMatchObject({ pendingIncomingUnits: 0, physicalUnits: 6 });
    await expectInvariants();
  });

  it('a reported source discrepancy freezes other work until manager resolution', async () => {
    const received = await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: 'RICE', quantity: 10 });
    const first = await w.mgr.qcTask(received.balanceId, 5, w.fixtures.workerId);
    const second = await w.mgr.qcTask(received.balanceId, 5, w.worker2Id);
    await w.wrk.startTask(first.id);
    await w.wrk.reportException(first.id, 'Source count uncertain', 8);
    expect(errorOf(await w.wrk2.start(second.id)).code).toBe('INVALID_TRANSITION');
    const discrepancy = (await w.mgr.task(first.id)).openException!;
    expect((await w.mgr.resolve(discrepancy.id, 'RESUME', 'Count verified; no loss')).status).toBe(200);
    expect((await w.wrk2.start(second.id)).status).toBe(200);
    await expectInvariants();
  });

  // ---------------------------------------------------------------- atomicity
  describe('atomicity (AT-16, NFR-001)', () => {
    /** Runs `fn` with `privilege` on `table` revoked from the runtime role, restoring it afterwards. */
    async function withoutPrivilege<T>(table: string, privilege: 'UPDATE', fn: () => Promise<T>): Promise<T> {
      await owner.query(`REVOKE ${privilege} ON wms.${table} FROM wms_runtime`);
      try {
        return await fn();
      } finally {
        await owner.query(`GRANT ${privilege} ON wms.${table} TO wms_runtime`);
      }
    }

    it('a receipt failing after its layer, movement and balance were written leaves nothing behind', async () => {
      const { taskId } = await startedReceipt(10);
      const before = await footprint();
      // The line counter update is the step after the ledger writes: make exactly it fail.
      const res = await withoutPrivilege('inbound_lines', 'UPDATE', () => w.wrk.confirm(taskId, receipt(5)));
      expect(res.status).toBe(500);
      expect(await footprint()).toEqual(before);
      expect(await w.mgr.task(taskId)).toMatchObject({ confirmed: 0, status: 'IN_PROGRESS' });
      // The same key then applies normally (a failure records no operation).
      expect((await w.wrk.confirm(taskId, receipt(5))).status).toBe(200);
      await expectInvariants();
    });

    it('a putaway failing after the stock moved rolls the move and the claims back', async () => {
      const received = await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: 'RICE', quantity: 10 });
      const accepted = await acceptAll(w, owner, received.balanceId, 10, 'RICE', null);
      const put = await w.mgr.putawayTask(accepted, 10, w.ambient.id, w.fixtures.workerId);
      await w.wrk.startTask(put.id);
      const before = await footprint();
      const confirm = { type: 'PUTAWAY' as const, quantity: 10, sourceLocationScan: 'RCV-1', skuScan: 'RICE', batchScan: null, destinationLocationScan: 'A-1' };
      const res = await withoutPrivilege('tasks', 'UPDATE', () => w.wrk.confirm(put.id, confirm));
      expect(res.status).toBe(500);
      expect(await footprint()).toEqual(before);
      expect((await loadOf(w, w.ambient.id))).toMatchObject({ physicalUnits: 0, pendingIncomingUnits: 10 });
      await expectInvariants();
    });
  });

  // ---------------------------------------------------------------- concurrency
  describe('concurrency (AT-05, AT-23, NFR-002)', () => {
    it('AT-05: concurrent putaway requests beyond the destination capacity: only the valid claim succeeds', async () => {
      const small = await w.catalog.location(w.zone.id, 'C-S', { capabilities: ['CHILLED'], unitCapacity: 15 });
      const a = await receiveInFull(w, owner, { skuId: w.milk.id, skuScan: 'MILK', quantity: 10, batchCode: 'B1', expiryDate: '2027-01-10' });
      const b = await receiveInFull(w, owner, { skuId: w.milk.id, skuScan: 'MILK', quantity: 10, batchCode: 'B2', expiryDate: '2027-01-11' });
      const aAccepted = await acceptAll(w, owner, a.balanceId, 10, 'MILK', 'B1');
      const bAccepted = await acceptAll(w, owner, b.balanceId, 10, 'MILK', 'B2');
      const responses = await race([
        () => w.mgr.createPutawayTask({ sourceBalanceId: aAccepted, quantity: 10, destinationLocationId: small.id, assigneeUserId: null }),
        () => w.mgr.createPutawayTask({ sourceBalanceId: bAccepted, quantity: 10, destinationLocationId: small.id, assigneeUserId: null }),
      ]);
      expect(outcomes(responses)).toEqual(['201', '409 CAPACITY_EXCEEDED']);
      expect((await loadOf(w, small.id))).toMatchObject({ pendingIncomingUnits: 10 });
      await expectInvariants();
    });

    it('concurrent claims on one source and concurrent receipts on one line cannot exceed stock or the remainder', async () => {
      const received = await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: 'RICE', quantity: 10 });
      const qcs = await race([
        () => w.mgr.createQcTask({ sourceBalanceId: received.balanceId, quantity: 6, assigneeUserId: null }),
        () => w.mgr.createQcTask({ sourceBalanceId: received.balanceId, quantity: 6, assigneeUserId: null }),
      ]);
      expect(outcomes(qcs)).toEqual(['201', '409 INSUFFICIENT_STOCK']);

      const { taskId } = await startedReceipt(10);
      const receipts = await race([() => w.wrk.confirm(taskId, receipt(6, 'B1')), () => w.wrk.confirm(taskId, receipt(6, 'B1'))]);
      expect(outcomes(receipts)).toEqual(['200', '409 QUANTITY_EXCEEDS_REMAINING']);
      expect((await w.mgr.task(taskId)).confirmed).toBe(6);
      await expectInvariants();
    });

    it('AT-23: 100 kg limit, 60 kg stored, 30 kg pending: a 20 kg putaway is refused; concurrent 10 kg requests fit once; confirm and cancel update the claim', async () => {
      const scale = await w.catalog.location(w.zone.id, 'W-1', { maxWeightG: 100_000 });
      const received = await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: 'RICE', quantity: 120 });
      const accepted = await acceptAll(w, owner, received.balanceId, 120, 'RICE', null);
      const stored = await w.mgr.putawayTask(accepted, 60, scale.id, w.fixtures.workerId);
      await w.wrk.startTask(stored.id);
      await w.wrk.confirmTask(stored.id, { type: 'PUTAWAY', quantity: 60, sourceLocationScan: 'RCV-1', skuScan: 'RICE', batchScan: null, destinationLocationScan: 'W-1' });
      const pending = await w.mgr.putawayTask(accepted, 30, scale.id, w.fixtures.workerId);
      expect((await loadOf(w, scale.id))).toMatchObject({ physicalWeightG: 60_000, pendingIncomingWeightG: 30_000 });

      const over = await w.mgr.createPutawayTask({ sourceBalanceId: accepted, quantity: 20, destinationLocationId: scale.id, assigneeUserId: null });
      expect([over.status, errorOf(over).code]).toEqual([409, 'WEIGHT_EXCEEDED']);
      const responses = await race([
        () => w.mgr.createPutawayTask({ sourceBalanceId: accepted, quantity: 10, destinationLocationId: scale.id, assigneeUserId: null }),
        () => w.mgr.createPutawayTask({ sourceBalanceId: accepted, quantity: 10, destinationLocationId: scale.id, assigneeUserId: null }),
      ]);
      expect(outcomes(responses)).toEqual(['201', '409 WEIGHT_EXCEEDED']);
      const extra = responses.find((res) => res.status === 201)!;

      // Confirming converts pending into physical weight; cancelling releases the pending claim.
      await w.wrk.startTask(pending.id);
      await w.wrk.confirmTask(pending.id, { type: 'PUTAWAY', quantity: 30, sourceLocationScan: 'RCV-1', skuScan: 'RICE', batchScan: null, destinationLocationScan: 'W-1' });
      expect((await loadOf(w, scale.id))).toMatchObject({ physicalWeightG: 90_000, pendingIncomingWeightG: 10_000 });
      const extraId = (commandResponseSchema.parse(extra.body).result as { id: string }).id;
      expect((await w.mgr.cancel(extraId, 'Not needed')).status).toBe(200);
      expect((await loadOf(w, scale.id))).toMatchObject({ physicalWeightG: 90_000, pendingIncomingWeightG: 0 });
      await expectInvariants();
    });
  });

  it('commands need the same-origin header and an Idempotency-Key', async () => {
    const { taskId } = await startedReceipt(5);
    const path = `/api/v1/warehouses/${w.fixtures.warehouseId}/tasks/${taskId}/confirm`;
    const noKey = await request(w.app).post(path).set('Origin', ORIGIN).set('Cookie', cookieHeader(w.worker.token)).send(receipt(1));
    expect(noKey.status).toBe(400);
    const foreign = await request(w.app).post(path).set('Origin', 'https://evil.example').set('Cookie', cookieHeader(w.worker.token)).set('Idempotency-Key', randomUUID()).send(receipt(1));
    expect(foreign.status).toBe(403);
    expect(await count('inventory_movements')).toBe(0);
  });
});
