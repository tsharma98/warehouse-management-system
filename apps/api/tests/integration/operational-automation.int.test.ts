import { assignmentOverviewSchema, commandResponseSchema, orderSchema, outboundDetailSchema, type ConfirmTaskRequest, type Location, type Order } from '@wms/contracts';
import type { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDataSource } from '../helpers/database.js';
import { expectInventoryInvariants } from '../helpers/inventory-oracle.js';
import { ORDER_INVARIANTS } from '../helpers/orders-oracle.js';
import { OUTBOUND_INVARIANTS } from '../helpers/outbound-oracle.js';
import {
  dedicate,
  expect200,
  REPLENISHMENT_INVARIANTS,
  replenishmentTasks,
  setupReplenishmentWorld,
  totalPhysical,
  type ReplenishmentWorld,
} from '../helpers/replenishment.js';

/**
 * INT-01: dedicated picking and replenishment (REP-01–05, D-050–D-054) together with automatic
 * assignment (AUTO-01/02, D-048), through the production application and PostgreSQL. The
 * replenishment executable-state provider is registered with the assignment engine, so
 * replenishment work is assigned like every other task type, and refused with the provider's
 * reason when its source is unusable. Manual assignment and direct picking are unchanged.
 */
describe('INT-01 operational automation: replenishment with automatic assignment', () => {
  let db: DataSource, owner: DataSource, w: ReplenishmentWorld;
  let oil: { id: string; code: string }, pick2: Location, staging: Location;
  beforeAll(async () => {
    db = createTestDataSource('runtime');
    owner = createTestDataSource('migrator');
    await Promise.all([db.initialize(), owner.initialize()]);
  });
  afterAll(async () => { await Promise.all([db.destroy(), owner.destroy()]); });
  beforeEach(async () => {
    w = await setupReplenishmentWorld(db, owner);
    oil = await w.catalog.sku('OIL', { unitWeightG: 1_000 });
    pick2 = await w.catalog.location(w.zone.id, 'P-2', { unitCapacity: 60 });
    staging = await w.catalog.location(w.zone.id, 'STAGE', { type: 'STAGING', capabilities: ['CHILLED'], unitCapacity: 500 });
  });
  afterEach(() => expectInventoryInvariants(owner, [...ORDER_INVARIANTS, ...OUTBOUND_INVARIANTS, ...REPLENISHMENT_INVARIANTS]));

  // ---- automatic assignment (Codex's manager API, unchanged)
  const overview = async () => assignmentOverviewSchema.parse(expect200(await w.mgr.get('/assignment')).body);
  async function available(userId: string) {
    const member = (await overview()).members.find((m) => m.userId === userId)!;
    expect200(await w.mgr.post(`/assignment/members/${userId}/availability`, { available: true, expectedVersion: member.version, reason: 'Manager verified availability' }));
  }
  async function automatic() {
    const { settings } = await overview();
    expect200(await w.mgr.post('/assignment/settings', { mode: 'AUTOMATIC', expectedVersion: settings.version, reason: 'Manager enabled automatic assignment' }));
  }
  const assigneeOf = async (taskId: string) => (await w.mgr.task(taskId)).assignee?.userId ?? null;
  const autoAssigned = async (taskId: string) =>
    owner.query<{ assignee: string; trigger: string }[]>(
      `SELECT a.after->>'assigneeUserId' AS assignee, a.after->>'trigger' AS trigger FROM wms.audit_events a
        WHERE a.action = 'task.auto-assign' AND a.entity_id = $1`, [taskId]);

  // ---- outbound (unchanged workflow)
  const current = async (id: string) => orderSchema.parse(expect200(await w.mgr.get(`/orders/${id}`)).body);
  const detail = async (id: string) => outboundDetailSchema.parse(expect200(await w.mgr.get(`/orders/${id}/outbound`)).body);
  async function reserve(order: Order) {
    const response = commandResponseSchema.parse(expect200(await w.mgr.post(`/orders/${order.id}/reserve`, { expectedVersion: order.version })).body);
    return { outcome: response.outcome, order: orderSchema.parse(response.result) };
  }
  async function release(order: Order, assigneeUserId: string | null) {
    const fresh = await current(order.id);
    return orderSchema.parse(commandResponseSchema.parse(expect200(await w.mgr.post(`/orders/${order.id}/release`, {
      expectedVersion: fresh.version, packingLocationId: w.packing.id, assigneeUserId,
    })).body).result);
  }
  const openTasks = async (orderId: string, type: string) => (await detail(orderId)).tasks.filter((t) => t.type === type && t.status === 'OPEN');
  async function outboundTask(orderId: string, type: 'PACK' | 'STAGE' | 'DISPATCH') {
    const response = await w.mgr.post(`/orders/${orderId}/outbound-tasks`, { type, destinationLocationId: type === 'STAGE' ? staging.id : null, assigneeUserId: null });
    expect(response.status, response.text).toBe(201);
    return (commandResponseSchema.parse(response.body).result as { taskIds: string[] }).taskIds;
  }
  /** The worker API of `userId`: what a worker does on the scanner. */
  const scanner = (userId: string) => (userId === w.worker.userId ? w.wrk : w.wrk2);
  const replenish = (task: { sourceLocationScan: string; skuScan: string; batchScan?: string | null; destinationLocationScan: string }, quantity: number): ConfirmTaskRequest =>
    ({ type: 'REPLENISHMENT', quantity, batchScan: null, ...task });

  it('threshold and demand replenishment, waiting order, automatic reservation, manual release and automatically assigned outbound work, to dispatch', async () => {
    // Dedicated reserve and pick-face locations with minimum and maximum thresholds.
    await w.place(w.pick, w.rice.id, 15);
    await w.place(w.reserve1, w.rice.id, 200);
    await w.place(w.reserve2, oil.id, 120);
    await dedicate(w, w.pick, w.rice.id, { min: 20, max: 60 });
    await dedicate(w, pick2, oil.id, { min: 0, max: 40 }, { thresholdEnabled: false });
    const physical = await totalPhysical(owner);
    // Automatic assignment with two eligible available workers.
    await available(w.worker.userId);
    await available(w.worker2.userId);
    await automatic();
    const [first, second] = [w.worker.userId, w.worker2.userId].sort();

    // Low-stock threshold: 15 on P-1 is below its minimum of 20; refill to the maximum of 60.
    await w.rep.planned(w.rice.id);
    const [threshold] = await replenishmentTasks(owner);
    expect(threshold).toMatchObject({ replenishment_trigger: 'MIN_MAX', planned: 45, status: 'OPEN' });
    expect(await assigneeOf(threshold!.id)).toBe(first); // equal workload: ascending user ID
    expect(await autoAssigned(threshold!.id)).toEqual([{ assignee: first, trigger: 'replenishment.plan' }]);

    // Demand: an OIL order beyond its (empty) pick face waits; replenishment is planned and assigned.
    const order = await w.rep.order([{ skuId: oil.id, quantity: 25 }]);
    const held = await reserve(order);
    expect(held).toMatchObject({ outcome: 'HELD', order: { lifecycle: 'OPEN', holdReason: 'Waiting for replenishment: OIL needs 25 at its pick faces; 0 available there.' } });
    const demand = (await replenishmentTasks(owner)).find((t) => t.id !== threshold!.id)!;
    expect(demand).toMatchObject({ replenishment_trigger: 'DEMAND', planned: 25, status: 'OPEN' });
    expect(await assigneeOf(demand.id)).toBe(second); // the less loaded worker
    expect(await autoAssigned(demand.id)).toEqual([{ assignee: second, trigger: 'order.reserve' }]);
    expect((await w.rep.overview()).waitingOrders).toMatchObject([{ id: order.id }]);

    // The demand worker executes on the scanner; the waiting order is reserved automatically.
    await scanner(second!).startTask(demand.id);
    expect200(await scanner(second!).confirm(demand.id, replenish({ sourceLocationScan: 'R-2', skuScan: 'OIL', destinationLocationScan: 'P-2' }, 25)));
    const reserved = await current(order.id);
    expect(reserved).toMatchObject({ lifecycle: 'RESERVED', holdReason: null });
    const [after] = await owner.query<{ actor: string; outcome: string }[]>(
      `SELECT o.actor_user_id AS actor, a.after->>'outcome' AS outcome FROM wms.audit_events a JOIN wms.operations o ON o.id = a.operation_id
        WHERE a.action = 'order.reserve-after-replenishment' AND a.entity_id = $1`, [order.id]);
    expect(after).toEqual({ actor: second, outcome: 'APPLIED' });

    // Picking release stays an explicit manager operation; with no assignee the picks are assigned
    // automatically, to the worker with fewer active tasks (the first still holds the RICE refill).
    const released = await release(reserved, null);
    expect(released.lifecycle).toBe('RELEASED');
    const picks = await openTasks(order.id, 'PICK');
    expect(picks.length).toBeGreaterThan(0);
    for (const pick of picks) {
      expect(await assigneeOf(pick.id)).toBe(second);
      expect(await autoAssigned(pick.id)).toEqual([{ assignee: second, trigger: 'order.release' }]);
      await scanner(second!).startTask(pick.id);
      expect200(await scanner(second!).confirm(pick.id, { type: 'PICK', quantity: pick.remaining, sourceLocationScan: 'P-2', skuScan: 'OIL', batchScan: null, destinationLocationScan: 'PACK' }));
    }

    // Pack, stage and dispatch through the existing outbound workflow, each assigned automatically.
    const [packId] = await outboundTask(order.id, 'PACK');
    const packer = (await assigneeOf(packId!))!;
    expect([first, second]).toContain(packer);
    /** The package confirmation of the existing workflow: package, location and every unit in custody. */
    async function packageBody(type: 'PACK' | 'DISPATCH'): Promise<ConfirmTaskRequest> {
      const d = await detail(order.id);
      return { type, packageScan: d.package!.code, locationScan: d.custody[0]!.locationCode, destinationLocationScan: null,
        contents: d.custody.map((b) => ({ balanceId: b.balanceId, skuScan: b.skuCode, batchScan: b.batchCode, quantity: b.quantity })) };
    }
    await scanner(packer).startTask(packId!);
    expect200(await scanner(packer).confirm(packId!, await packageBody('PACK')));
    for (const stageId of await outboundTask(order.id, 'STAGE')) {
      const stager = (await assigneeOf(stageId))!;
      expect(stager).not.toBeNull();
      const task = await w.mgr.task(stageId);
      await scanner(stager).startTask(stageId);
      expect200(await scanner(stager).confirm(stageId, { type: 'STAGE', quantity: task.remaining, sourceLocationScan: task.source!.locationCode, destinationLocationScan: 'STAGE', skuScan: 'OIL', batchScan: null, packageScan: (await detail(order.id)).package!.code }));
    }
    const [dispatchId] = await outboundTask(order.id, 'DISPATCH');
    const dispatcher = (await assigneeOf(dispatchId!))!;
    expect(dispatcher).not.toBeNull();
    await scanner(dispatcher).startTask(dispatchId!);
    expect200(await scanner(dispatcher).confirm(dispatchId!, await packageBody('DISPATCH')));
    expect((await current(order.id)).lifecycle).toBe('DISPATCHED');

    // The threshold refill is executed by its worker; P-1 reaches its maximum.
    await scanner(first!).startTask(threshold!.id);
    expect200(await scanner(first!).confirm(threshold!.id, replenish({ sourceLocationScan: 'R-1', skuScan: 'RICE', destinationLocationScan: 'P-1' }, 45)));
    const [face] = await owner.query<{ n: number }[]>('SELECT coalesce(sum(quantity), 0)::int AS n FROM wms.inventory_balances WHERE location_id = $1', [w.pick.id]);
    expect(face!.n).toBe(60);
    expect(await totalPhysical(owner)).toBe(physical - 25); // only the dispatched units left the warehouse
  });

  it('no eligible worker: replenishment work stays queued with a reason, and a manager can still assign it by hand', async () => {
    await w.place(w.reserve1, w.rice.id, 200);
    await dedicate(w, w.pick, w.rice.id, { min: 0, max: 50 });
    await automatic(); // no member has been made available

    const order = await w.rep.order([{ skuId: w.rice.id, quantity: 30 }]);
    expect((await reserve(order)).outcome).toBe('HELD');
    const [task] = await replenishmentTasks(owner);
    expect(task).toMatchObject({ replenishment_trigger: 'DEMAND', assignee_user_id: null });
    expect((await overview()).queue.find((q) => q.taskId === task!.id)?.reason).toContain('No active warehouse member');

    expect200(await w.mgr.assign(task!.id, w.worker.userId));
    await w.wrk.startTask(task!.id);
    expect200(await w.wrk.confirm(task!.id, replenish({ sourceLocationScan: 'R-1', skuScan: 'RICE', destinationLocationScan: 'P-1' }, 30)));
    expect((await current(order.id)).lifecycle).toBe('RESERVED');
  });

  it('the replenishment provider keeps unusable work queued with its reason: expired reserve stock is not assigned', async () => {
    await w.place(w.cold1, w.milk.id, 40, { batchCode: 'B1', expiryDate: '2026-12-20' });
    await dedicate(w, w.coldPick, w.milk.id, { min: 10, max: 30 });
    await w.rep.planned(w.milk.id); // MANUAL mode: planned, not assigned
    const [task] = await replenishmentTasks(owner);
    expect(task).toMatchObject({ replenishment_trigger: 'MIN_MAX', planned: 30, assignee_user_id: null });

    w.clock.set('2026-12-21T06:00:00.000Z'); // the reserve batch has expired
    await available(w.worker.userId);
    await automatic();
    expect(await assigneeOf(task!.id)).toBeNull();
    expect((await overview()).queue.find((q) => q.taskId === task!.id)).toMatchObject({ executable: false, reason: 'The reserve stock has expired.' });
  });

  it('manual assignment and direct picking are unchanged: nothing is assigned automatically in MANUAL mode', async () => {
    await w.place(w.reserve1, w.rice.id, 100);
    await available(w.worker.userId); // available, but the warehouse stays in MANUAL mode
    const order = await w.rep.order([{ skuId: w.rice.id, quantity: 20 }]);
    const direct = await reserve(order);
    expect(direct).toMatchObject({ outcome: 'APPLIED', order: { lifecycle: 'RESERVED' } });
    expect(await replenishmentTasks(owner)).toEqual([]);

    await release(direct.order, null);
    const [pick] = await openTasks(order.id, 'PICK');
    expect(await assigneeOf(pick!.id)).toBeNull();
    expect200(await w.mgr.assign(pick!.id, w.worker2.userId));
    await w.wrk2.startTask(pick!.id);
    expect200(await w.wrk2.confirm(pick!.id, { type: 'PICK', quantity: pick!.remaining, sourceLocationScan: 'R-1', skuScan: 'RICE', batchScan: null, destinationLocationScan: 'PACK' }));
    expect(await owner.query("SELECT id FROM wms.audit_events WHERE action = 'task.auto-assign'")).toEqual([]);
  });
});
