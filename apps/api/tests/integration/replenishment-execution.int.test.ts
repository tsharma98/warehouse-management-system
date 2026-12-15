import { commandResponseSchema, confirmTaskResultSchema, EMPTY_SPATIAL, type ConfirmTaskRequest } from '@wms/contracts';
import type { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { replenishmentExecutability, replenishmentExecutionReason } from '../../src/modules/replenishment/replenishment.execution.js';
import { errorOf } from '../helpers/app.js';
import { createTestDataSource } from '../helpers/database.js';
import { expectInventoryInvariants } from '../helpers/inventory-oracle.js';
import { holdLock, lockWaiters, release, track } from '../helpers/locks.js';
import { ORDER_INVARIANTS } from '../helpers/orders-oracle.js';
import {
  dedicate,
  expect200,
  newKey,
  REPLENISHMENT_INVARIANTS,
  replenishmentTasks,
  setupReplenishmentWorld,
  totalPhysical,
  type ReplenishmentWorld,
} from '../helpers/replenishment.js';

/**
 * REP-03: a planned REPLENISHMENT task runs through the existing task lifecycle with manual
 * assignment (assign, start, scan and confirm, report an exception, close short, cancel). Each
 * confirmation is one REPLENISHMENT movement from the reserve layer to the pick face.
 */
describe('REP-03 replenishment execution', () => {
  let db: DataSource, owner: DataSource, w: ReplenishmentWorld;
  beforeAll(async () => {
    db = createTestDataSource('runtime');
    owner = createTestDataSource('migrator');
    await Promise.all([db.initialize(), owner.initialize()]);
  });
  afterAll(async () => { await Promise.all([db.destroy(), owner.destroy()]); });
  beforeEach(async () => { w = await setupReplenishmentWorld(db, owner); });
  afterEach(() => expectInventoryInvariants(owner, [...ORDER_INVARIANTS, ...REPLENISHMENT_INVARIANTS]));

  /** 10 RICE on P-1 (min 20, max 50) and 200 in reserve R-1: one planned task of 40 units. */
  async function plannedRice() {
    await w.place(w.pick, w.rice.id, 10);
    const reserve = await w.place(w.reserve1, w.rice.id, 200);
    await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    const plan = await w.rep.planned();
    expect(plan.createdTaskIds).toHaveLength(1);
    return { taskId: plan.createdTaskIds[0]!, reserve };
  }
  const confirmation = (quantity: number, overrides: Partial<Record<string, unknown>> = {}) =>
    ({ type: 'REPLENISHMENT', quantity, sourceLocationScan: 'R-1', skuScan: 'RICE', batchScan: null, destinationLocationScan: 'P-1', ...overrides }) as ConfirmTaskRequest;
  const unitsAt = async (locationId: string) =>
    (await owner.query<{ n: number }[]>(`SELECT coalesce(sum(quantity), 0)::int AS n FROM wms.inventory_balances WHERE location_id = $1`, [locationId]))[0]!.n;
  const count = async (table: string) => (await owner.query<{ n: number }[]>(`SELECT count(*)::int AS n FROM wms.${table}`))[0]!.n;
  const taskRow = async (taskId: string) => (await replenishmentTasks(owner)).find((t) => t.id === taskId)!;
  const assignAndStart = async (taskId: string) => {
    expect200(await w.mgr.assign(taskId, w.fixtures.workerId));
    await w.wrk.startTask(taskId);
  };

  it('a worker works an assigned task in parts by scanning; stock is conserved and the layer keeps its identity', async () => {
    const { taskId, reserve } = await plannedRice();
    const physical = await totalPhysical(owner);
    expect200(await w.mgr.assign(taskId, w.fixtures.workerId));

    // The worker sees the work with its trigger, source and destination.
    const mine = await w.wrk.tasks('?mine=true&status=ACTIVE&type=REPLENISHMENT');
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]).toMatchObject({
      id: taskId, type: 'REPLENISHMENT', planned: 40, source: { locationCode: 'R-1' }, destination: { locationCode: 'P-1' },
      replenishment: { trigger: 'MIN_MAX' },
    });

    await w.wrk.startTask(taskId);
    const key = newKey();
    const first = await w.wrk.confirm(taskId, confirmation(15), key);
    expect(first.status).toBe(200);
    const movements = await count('inventory_movements');
    const replay = await w.wrk.confirm(taskId, confirmation(15), key);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual({ ...first.body, replayed: true });
    expect(await count('inventory_movements')).toBe(movements);
    expect(await taskRow(taskId)).toMatchObject({ status: 'IN_PROGRESS', confirmed: 15 });
    expect([await unitsAt(w.pick.id), await unitsAt(w.reserve1.id)]).toEqual([25, 185]);

    const done = confirmTaskResultSchema.parse(commandResponseSchema.parse(expect200(await w.wrk.confirm(taskId, confirmation(25))).body).result);
    expect(done.task).toMatchObject({ status: 'COMPLETED', confirmed: 40 });
    expect(done.lotId).toBe(reserve.lotId);
    expect([await unitsAt(w.pick.id), await unitsAt(w.reserve1.id)]).toEqual([50, 160]);
    expect(await totalPhysical(owner)).toBe(physical);

    const moved = await owner.query<{ type: string; quantity: number; lot_id: string }[]>(
      `SELECT type, quantity, lot_id FROM wms.inventory_movements WHERE task_id = $1 ORDER BY quantity`, [taskId]);
    expect(moved).toEqual([
      { type: 'REPLENISHMENT', quantity: 15, lot_id: reserve.lotId },
      { type: 'REPLENISHMENT', quantity: 25, lot_id: reserve.lotId },
    ]);
    const atFace = await owner.query<{ quantity: number; condition: string; commitment_id: string | null }[]>(
      `SELECT quantity, condition, commitment_id FROM wms.inventory_balances WHERE location_id = $1 AND lot_id = $2`, [w.pick.id, reserve.lotId]);
    expect(atFace).toEqual([{ quantity: 40, condition: 'ACCEPTED', commitment_id: null }]);

    // Traceability: who did what to the task through the existing audit trail (the fixed test
    // clock gives every row the same time, so the trail is compared as a multiset).
    const trail = await owner.query<{ action: string; actor: string }[]>(
      `SELECT a.action, o.actor_user_id AS actor FROM wms.audit_events a JOIN wms.operations o ON o.id = a.operation_id
        WHERE a.entity_type = 'task' AND a.entity_id = $1 ORDER BY a.action, o.actor_user_id`, [taskId]);
    expect(trail).toEqual([
      { action: 'task.assign', actor: w.manager.userId },
      { action: 'task.confirm', actor: w.worker.userId },
      { action: 'task.confirm', actor: w.worker.userId },
      { action: 'task.create', actor: w.manager.userId },
      { action: 'task.start', actor: w.worker.userId },
    ]);
    // The pick face is full again: nothing more to plan.
    expect((await w.rep.preview()).policies).toMatchObject([{ status: 'NOT_NEEDED', availableUnits: 50, incomingUnits: 0 }]);
  });

  it('refuses wrong scans and an excess quantity before any write', async () => {
    const { taskId } = await plannedRice();
    await assignAndStart(taskId);
    const before = { task: await taskRow(taskId), movements: await count('inventory_movements'), audits: await count('audit_events') };
    const refusals: [Partial<Record<string, unknown>>, number, string][] = [
      [{ sourceLocationScan: 'R-2' }, 409, 'IDENTITY_MISMATCH'],
      [{ skuScan: 'MILK' }, 409, 'IDENTITY_MISMATCH'],
      [{ batchScan: 'B1' }, 409, 'IDENTITY_MISMATCH'],
      [{ destinationLocationScan: 'PC-1' }, 409, 'IDENTITY_MISMATCH'],
      [{ quantity: 41 }, 409, 'QUANTITY_EXCEEDS_REMAINING'],
      [{ type: 'PUTAWAY' }, 400, 'VALIDATION_FAILED'],
    ];
    for (const [overrides, status, code] of refusals) {
      const res = await w.wrk.confirm(taskId, confirmation(overrides.quantity as number ?? 10, overrides));
      expect([res.status, errorOf(res).code], JSON.stringify(overrides)).toEqual([status, code]);
    }
    expect({ task: await taskRow(taskId), movements: await count('inventory_movements'), audits: await count('audit_events') }).toEqual(before);
  });

  it('batch-tracked stock: the SKU may be scanned by barcode, and the batch must match', async () => {
    await w.place(w.cold1, w.milk.id, 50, { batchCode: 'B1', expiryDate: '2027-01-31' });
    await dedicate(w, w.coldPick, w.milk.id, { min: 10, max: 40 });
    const [taskId] = (await w.rep.planned()).createdTaskIds;
    await assignAndStart(taskId!);
    const milk = { sourceLocationScan: 'c-1', skuScan: '8901234567890', destinationLocationScan: 'pc-1' };
    const missing = await w.wrk.confirm(taskId!, confirmation(40, { ...milk, batchScan: null }));
    expect([missing.status, errorOf(missing).code]).toEqual([409, 'IDENTITY_MISMATCH']);
    expect200(await w.wrk.confirm(taskId!, confirmation(40, { ...milk, batchScan: ' b1 ' })));
    expect([await unitsAt(w.coldPick.id), await unitsAt(w.cold1.id)]).toEqual([40, 10]);
  });

  it('only the assignee works the task; assignment and cancellation stay with the manager', async () => {
    const { taskId } = await plannedRice();
    for (const res of [await w.wrk.assign(taskId, w.fixtures.workerId), await w.wrk.cancel(taskId, 'not mine to cancel')]) {
      expect(res.status).toBe(403);
    }
    expect((await w.wrk.start(taskId)).status).toBe(403); // unassigned
    expect200(await w.mgr.assign(taskId, w.fixtures.workerId));
    expect((await w.wrk2.start(taskId)).status).toBe(403);
    await w.wrk.startTask(taskId);
    expect((await w.wrk2.confirm(taskId, confirmation(10))).status).toBe(403);
    // Started work is not cancelled: it is reported and closed short instead.
    const cancel = await w.mgr.cancel(taskId, 'changed my mind');
    expect([cancel.status, errorOf(cancel).code]).toEqual([409, 'INVALID_TRANSITION']);
    expect(await taskRow(taskId)).toMatchObject({ status: 'IN_PROGRESS', confirmed: 0 });
  });

  it('cancelling unstarted work releases its claims, and planning creates the work again', async () => {
    const { taskId, reserve } = await plannedRice();
    expect200(await w.mgr.cancel(taskId, 'Bay R-1 is being recounted'));
    expect(await taskRow(taskId)).toMatchObject({ status: 'CANCELLED', confirmed: 0 });
    expect(await count('inventory_movements')).toBe(2); // the two fixture placements only
    const preview = await w.rep.preview();
    expect(preview.policies).toMatchObject([{ status: 'PLANNED', incomingUnits: 0, moves: [{ sourceBalanceId: reserve.balanceId, quantity: 40 }] }]);
    const again = await w.rep.planned();
    expect(again.createdTaskIds).toHaveLength(1);
    expect(again.createdTaskIds[0]).not.toBe(taskId);
  });

  it('a reported discrepancy stops the task; closing short releases the remainder without moving stock', async () => {
    const { taskId } = await plannedRice();
    await assignAndStart(taskId);
    expect200(await w.wrk.confirm(taskId, confirmation(15)));
    expect200(await w.wrk.reportException(taskId, 'Only 15 units were in the bay', 0));
    expect(await taskRow(taskId)).toMatchObject({ status: 'EXCEPTION', confirmed: 15 });
    const blocked = await w.wrk.confirm(taskId, confirmation(5));
    expect([blocked.status, errorOf(blocked).code]).toEqual([409, 'INVALID_TRANSITION']);
    // The disputed reserve layer is frozen while the discrepancy is open.
    expect((await w.rep.preview()).policies).toMatchObject([{ incomingUnits: 25 }]);

    const physical = await totalPhysical(owner);
    expect200(await w.mgr.closeShort(taskId, 'Reserve count requested'));
    expect(await taskRow(taskId)).toMatchObject({ status: 'COMPLETED', confirmed: 15, closed_short: 25 });
    expect(await totalPhysical(owner)).toBe(physical);
    expect([await unitsAt(w.pick.id), await unitsAt(w.reserve1.id)]).toEqual([25, 185]);
    // 25 units on the face is above the minimum of 20: no new work.
    expect((await w.rep.preview()).policies).toMatchObject([{ status: 'NOT_NEEDED', incomingUnits: 0 }]);
  });

  it('refuses to start from an expired source or onto a blocked pick face, and reports the task as not executable', async () => {
    await w.place(w.cold1, w.milk.id, 50, { batchCode: 'B1', expiryDate: '2026-12-20' });
    await dedicate(w, w.coldPick, w.milk.id, { min: 10, max: 40 });
    const [taskId] = (await w.rep.planned()).createdTaskIds;
    const executability = (date: string) => replenishmentExecutability(db, w.fixtures.warehouseId, taskId!, date);
    expect(await executability('2026-12-15')).toEqual({ executable: true, reasons: [] });
    expect200(await w.mgr.assign(taskId!, w.fixtures.workerId));

    w.clock.set('2026-12-20T06:00:00.000Z');
    const expired = await w.wrk.start(taskId!);
    expect([expired.status, errorOf(expired).code]).toEqual([409, 'INELIGIBLE_STOCK']);
    expect(await executability('2026-12-20')).toEqual({ executable: false, reasons: ['SOURCE_EXPIRED'] });
    const provider = (businessDate: string) => replenishmentExecutionReason({ manager: db.manager, warehouse: { id: w.fixtures.warehouseId }, businessDate }, { id: taskId! });
    expect(await provider('2026-12-20')).toBe('The reserve stock has expired.');
    expect(await provider('2026-12-15')).toBeNull();

    w.clock.set('2026-12-15T06:00:00.000Z');
    const face = (await w.rep.locations()).find((l) => l.id === w.coldPick.id)!;
    expect200(await w.catalog.put(`/locations/${w.coldPick.id}`, {
      expectedVersion: face.version, type: 'STORAGE', active: true, blocked: true, capabilities: ['CHILLED'], unitCapacity: 60, maxWeightG: null,
      spatial: EMPTY_SPATIAL,
    }));
    const onto = await w.wrk.start(taskId!);
    expect([onto.status, errorOf(onto).code]).toEqual([409, 'LOCATION_UNAVAILABLE']);
    expect(await executability('2026-12-15')).toEqual({ executable: false, reasons: ['DESTINATION_BLOCKED'] });
    expect(await provider('2026-12-15')).toBe('The pick face is blocked.');
    expect(await taskRow(taskId!)).toMatchObject({ status: 'OPEN', confirmed: 0 });
  });

  it('concurrent confirmations of one task never exceed its plan', async () => {
    const { taskId } = await plannedRice();
    await assignAndStart(taskId);
    const barrier = await holdLock(owner, 'SELECT id FROM wms.warehouses WHERE id=$1 FOR UPDATE', [w.fixtures.warehouseId]);
    try {
      const first = track(w.wrk.confirm(taskId, confirmation(30)));
      await lockWaiters(db, 1, [first]);
      const second = track(w.wrk.confirm(taskId, confirmation(30)));
      await lockWaiters(db, 2, [first, second]);
      await release(barrier, 'commit');
      const results = await Promise.all([first.promise, second.promise]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(results.map((r) => (r.status === 409 ? errorOf(r).code : null)).filter(Boolean)).toEqual(['QUANTITY_EXCEEDS_REMAINING']);
    } finally {
      await release(barrier, 'rollback');
    }
    expect(await taskRow(taskId)).toMatchObject({ status: 'IN_PROGRESS', confirmed: 30 });
    expect(await unitsAt(w.pick.id)).toBe(40);
  });
});
