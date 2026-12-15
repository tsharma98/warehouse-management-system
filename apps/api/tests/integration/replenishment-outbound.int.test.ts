import { commandResponseSchema, orderSchema, type ConfirmTaskRequest, type Order } from '@wms/contracts';
import type { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { errorOf } from '../helpers/app.js';
import { createTestDataSource } from '../helpers/database.js';
import { expectInventoryInvariants } from '../helpers/inventory-oracle.js';
import { holdLock, lockWaiters, release, track } from '../helpers/locks.js';
import { ORDER_INVARIANTS } from '../helpers/orders-oracle.js';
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
 * REP-04: outbound dependencies under dedicated picking (D-053). Orders for a SKU with an enabled
 * policy reserve only pick-face stock; an order that does not fit waits for replenishment, which
 * is planned at once, and is reserved automatically when the stock has arrived. Direct picking is
 * unchanged for DIRECT warehouses and for SKUs without a policy.
 */
describe('REP-04 replenishment and outbound picking', () => {
  let db: DataSource, owner: DataSource, w: ReplenishmentWorld;
  beforeAll(async () => {
    db = createTestDataSource('runtime');
    owner = createTestDataSource('migrator');
    await Promise.all([db.initialize(), owner.initialize()]);
  });
  afterAll(async () => { await Promise.all([db.destroy(), owner.destroy()]); });
  beforeEach(async () => { w = await setupReplenishmentWorld(db, owner); });
  afterEach(() => expectInventoryInvariants(owner, [...ORDER_INVARIANTS, ...REPLENISHMENT_INVARIANTS]));

  let minute = 0;
  /** A new order, one fixed-clock minute after the previous one, so FIFO by creation is defined. */
  async function newOrder(lines: { skuId: string; quantity: number }[]) {
    w.clock.set(new Date(Date.parse('2026-12-15T06:00:00.000Z') + ++minute * 60_000).toISOString());
    return w.rep.order(lines);
  }
  const current = async (id: string) => orderSchema.parse(expect200(await w.mgr.get(`/orders/${id}`)).body);
  async function reserve(order: Order) {
    const response = commandResponseSchema.parse(expect200(await w.mgr.post(`/orders/${order.id}/reserve`, { expectedVersion: order.version })).body);
    return { outcome: response.outcome, order: orderSchema.parse(response.result) };
  }
  /** Locations backing the order's commitments. */
  const backedFrom = async (orderId: string) =>
    (await owner.query<{ code: string; units: number }[]>(
      `SELECT l.code, sum(c.s)::int AS units FROM wms.commitments c JOIN wms.order_lines ol ON ol.id = c.order_line_id
         JOIN wms.inventory_balances b ON b.id = c.source_balance_id JOIN wms.locations l ON l.id = b.location_id
        WHERE ol.order_id = $1 AND c.s > 0 GROUP BY l.code ORDER BY l.code`, [orderId]));
  const confirmation = (quantity: number): ConfirmTaskRequest =>
    ({ type: 'REPLENISHMENT', quantity, sourceLocationScan: 'R-1', skuScan: 'RICE', batchScan: null, destinationLocationScan: 'P-1' });
  async function work(taskId: string, ...quantities: number[]) {
    expect200(await w.mgr.assign(taskId, w.fixtures.workerId));
    await w.wrk.startTask(taskId);
    for (const quantity of quantities) expect200(await w.wrk.confirm(taskId, confirmation(quantity)));
  }
  const automaticPlans = async () =>
    owner.query<{ cause: string; actor: string }[]>(
      `SELECT a.after->>'cause' AS cause, o.actor_user_id AS actor FROM wms.audit_events a JOIN wms.operations o ON o.id = a.operation_id
        WHERE a.action = 'replenishment.plan' AND (a.after->>'automatic')::boolean ORDER BY a.after->>'cause'`);

  it('direct picking is unchanged: DIRECT warehouses and SKUs without a policy reserve any eligible storage', async () => {
    await w.place(w.reserve1, w.rice.id, 100);
    const direct = await reserve(await newOrder([{ skuId: w.rice.id, quantity: 30 }]));
    expect(direct).toMatchObject({ outcome: 'APPLIED', order: { lifecycle: 'RESERVED', holdReason: null } });
    expect(await backedFrom(direct.order.id)).toEqual([{ code: 'R-1', units: 30 }]);

    // Dedicated picking for MILK only: RICE keeps direct picking from its reserve location.
    await w.place(w.cold1, w.milk.id, 40, { batchCode: 'B1', expiryDate: '2027-01-31' });
    await dedicate(w, w.coldPick, w.milk.id, { min: 5, max: 30 });
    const rice = await reserve(await newOrder([{ skuId: w.rice.id, quantity: 20 }]));
    expect(rice.outcome).toBe('APPLIED');
    expect(await backedFrom(rice.order.id)).toEqual([{ code: 'R-1', units: 20 }]);
    expect((await replenishmentTasks(owner)).length).toBe(0); // nothing automatic for MILK yet: no demand, nothing reserved
  });

  it('dedicated: an order beyond the pick-face stock waits; replenishment is planned at once, and the order is reserved from the pick face when it arrives', async () => {
    await w.place(w.pick, w.rice.id, 10);
    await w.place(w.reserve1, w.rice.id, 200);
    await dedicate(w, w.pick, w.rice.id, { min: 5, max: 50 });
    const physical = await totalPhysical(owner);

    const held = await reserve(await newOrder([{ skuId: w.rice.id, quantity: 30 }]));
    expect(held).toMatchObject({
      outcome: 'HELD',
      order: { lifecycle: 'OPEN', holdReason: 'Waiting for replenishment: RICE needs 30 at its pick faces; 10 available there.', commitments: [] },
    });
    const [demandTask] = await replenishmentTasks(owner);
    expect(demandTask).toMatchObject({ status: 'OPEN', planned: 20, replenishment_trigger: 'DEMAND', assignee_user_id: null });
    expect(await automaticPlans()).toEqual([{ cause: 'ORDER_HELD', actor: w.manager.userId }]);
    expect((await w.rep.overview()).waitingOrders).toMatchObject([{ id: held.order.id }]);

    // Picking cannot start before the stock is there: an OPEN order cannot be released.
    const early = await w.mgr.post(`/orders/${held.order.id}/release`, { expectedVersion: held.order.version, packingLocationId: w.packing.id, assigneeUserId: w.fixtures.workerId });
    expect(early.status).toBe(409);

    await work(demandTask!.id, 20);
    const reserved = await current(held.order.id);
    expect(reserved).toMatchObject({ lifecycle: 'RESERVED', holdReason: null });
    expect(await backedFrom(reserved.id)).toEqual([{ code: 'P-1', units: 30 }]);
    const automatic = await owner.query<{ actor: string; after: Record<string, unknown> }[]>(
      `SELECT o.actor_user_id AS actor, a.after FROM wms.audit_events a JOIN wms.operations o ON o.id = a.operation_id
        WHERE a.action = 'order.reserve-after-replenishment'`);
    expect(automatic).toHaveLength(1);
    expect(automatic[0]).toMatchObject({ actor: w.worker.userId, after: { automatic: true, outcome: 'APPLIED', skuId: w.rice.id } });
    // The reservation took all free stock of the face (below its minimum of 5): a min-max refill follows.
    const tasks = await replenishmentTasks(owner);
    expect(tasks).toHaveLength(2);
    expect(tasks.find((t) => t.id !== demandTask!.id)).toMatchObject({ status: 'OPEN', planned: 20, replenishment_trigger: 'MIN_MAX' });
    expect((await automaticPlans()).map((p) => p.cause)).toEqual(['ORDER_HELD', 'ORDER_RESERVED']);

    // Release and pick from the pick face, through the unchanged outbound workflow.
    const released = orderSchema.parse(commandResponseSchema.parse(expect200(await w.mgr.post(`/orders/${reserved.id}/release`, {
      expectedVersion: reserved.version, packingLocationId: w.packing.id, assigneeUserId: w.fixtures.workerId,
    })).body).result);
    expect(released.lifecycle).toBe('RELEASED');
    const picks = await owner.query<{ id: string; planned: number; code: string }[]>(
      `SELECT t.id, t.planned, l.code FROM wms.tasks t JOIN wms.inventory_balances b ON b.id = t.source_balance_id
         JOIN wms.locations l ON l.id = b.location_id WHERE t.order_id = $1 AND t.type = 'PICK' ORDER BY t.planned`, [reserved.id]);
    expect(picks.map((p) => p.code)).toEqual(picks.map(() => 'P-1'));
    expect(picks.reduce((sum, p) => sum + p.planned, 0)).toBe(30);
    for (const pick of picks) {
      await w.wrk.startTask(pick.id);
      expect200(await w.wrk.confirm(pick.id, { type: 'PICK', quantity: pick.planned, sourceLocationScan: 'P-1', skuScan: 'RICE', batchScan: null, destinationLocationScan: 'PACK' }));
    }
    expect(await totalPhysical(owner)).toBe(physical);
    // The refill already on its way covers the face: picking plans no duplicate.
    expect(await replenishmentTasks(owner)).toHaveLength(2);
  });

  it('waiting orders are served strictly FIFO: a later, smaller order does not overtake an earlier one', async () => {
    await w.place(w.reserve1, w.rice.id, 200);
    await dedicate(w, w.pick, w.rice.id, { min: 0, max: 50 });
    const first = await reserve(await newOrder([{ skuId: w.rice.id, quantity: 30 }]));
    const second = await reserve(await newOrder([{ skuId: w.rice.id, quantity: 15 }]));
    expect([first.outcome, second.outcome]).toEqual(['HELD', 'HELD']);
    const [forFirst, forSecond] = await replenishmentTasks(owner);
    expect([forFirst!.planned, forSecond!.planned]).toEqual([30, 15]);

    await work(forFirst!.id, 20); // 20 on the face: enough for the second order, not for the first
    expect([(await current(first.order.id)).lifecycle, (await current(second.order.id)).lifecycle]).toEqual(['OPEN', 'OPEN']);
    expect200(await w.wrk.confirm(forFirst!.id, confirmation(10)));
    expect([(await current(first.order.id)).lifecycle, (await current(second.order.id)).lifecycle]).toEqual(['RESERVED', 'OPEN']);
    await work(forSecond!.id, 15);
    expect((await current(second.order.id)).lifecycle).toBe('RESERVED');
    expect([await backedFrom(first.order.id), await backedFrom(second.order.id)]).toEqual([[{ code: 'P-1', units: 30 }], [{ code: 'P-1', units: 15 }]]);
    expect(await replenishmentTasks(owner)).toHaveLength(2);
  });

  it('orders that cannot be served by this SKU do not block the queue: one larger than every pick face, one short of another SKU', async () => {
    await w.place(w.reserve1, w.rice.id, 200);
    await dedicate(w, w.pick, w.rice.id, { min: 0, max: 50 });
    const oversized = await reserve(await newOrder([{ skuId: w.rice.id, quantity: 60 }]));
    const otherSku = await reserve(await newOrder([{ skuId: w.rice.id, quantity: 10 }, { skuId: w.milk.id, quantity: 5 }]));
    const small = await reserve(await newOrder([{ skuId: w.rice.id, quantity: 10 }]));
    expect([oversized.outcome, otherSku.outcome, small.outcome]).toEqual(['HELD', 'HELD', 'HELD']);
    const plan = await w.rep.preview();
    expect(plan.skus).toMatchObject([{ skuCode: 'RICE', largestLineUnits: 60, pickFaceMaximumUnits: 50, exceedsPickFaceCapacity: true }]);
    const [task] = await replenishmentTasks(owner);
    expect(task!.planned).toBe(50); // bounded by the pick-face maximum; the rest is reported, not planned

    await work(task!.id, 50);
    expect([
      (await current(oversized.order.id)).lifecycle, (await current(otherSku.order.id)).lifecycle, (await current(small.order.id)).lifecycle,
    ]).toEqual(['OPEN', 'OPEN', 'RESERVED']);
    expect((await current(otherSku.order.id)).holdReason).toMatch(/Waiting for replenishment: RICE/);
  });

  it('cancelling a waiting order loses no stock: the replenishment completes into free pick-face stock', async () => {
    await w.place(w.reserve1, w.rice.id, 200);
    await dedicate(w, w.pick, w.rice.id, { min: 0, max: 50 });
    const physical = await totalPhysical(owner);
    const held = await reserve(await newOrder([{ skuId: w.rice.id, quantity: 30 }]));
    const cancelled = orderSchema.parse(commandResponseSchema.parse(expect200(await w.mgr.post(`/orders/${held.order.id}/cancel`, {
      expectedVersion: held.order.version, reason: 'Customer cancelled',
    })).body).result);
    expect(cancelled.lifecycle).toBe('CANCELLED');
    expect((await w.rep.overview()).waitingOrders).toEqual([]);

    const [task] = await replenishmentTasks(owner);
    await work(task!.id, 30);
    expect(await totalPhysical(owner)).toBe(physical);
    expect((await w.rep.preview()).policies).toMatchObject([{ availableUnits: 30, incomingUnits: 0, status: 'NOT_NEEDED' }]);
    expect(await owner.query(`SELECT id FROM wms.commitments`)).toEqual([]);
  });

  it('an arriving replenishment and a manual reservation of the same waiting order reserve it once', async () => {
    await w.place(w.reserve1, w.rice.id, 200);
    await dedicate(w, w.pick, w.rice.id, { min: 0, max: 50 });
    const held = await reserve(await newOrder([{ skuId: w.rice.id, quantity: 30 }]));
    const [task] = await replenishmentTasks(owner);
    expect200(await w.mgr.assign(task!.id, w.fixtures.workerId));
    await w.wrk.startTask(task!.id);
    const waiting = await current(held.order.id);

    const barrier = await holdLock(owner, 'SELECT id FROM wms.warehouses WHERE id=$1 FOR UPDATE', [w.fixtures.warehouseId]);
    try {
      const arrival = track(w.wrk.confirm(task!.id, confirmation(30)));
      await lockWaiters(db, 1, [arrival]);
      const manual = track(w.mgr.post(`/orders/${held.order.id}/reserve`, { expectedVersion: waiting.version }));
      await lockWaiters(db, 2, [arrival, manual]);
      await release(barrier, 'commit');
      const [confirmed, reserved] = await Promise.all([arrival.promise, manual.promise]);
      expect(confirmed.status).toBe(200);
      expect(reserved.status).toBe(409); // the automatic reservation moved the order on first
      expect(errorOf(reserved).code).toBe('STALE_VERSION');
    } finally {
      await release(barrier, 'rollback');
    }
    expect(await current(held.order.id)).toMatchObject({ lifecycle: 'RESERVED' });
    expect(await backedFrom(held.order.id)).toEqual([{ code: 'P-1', units: 30 }]);
  });
});
