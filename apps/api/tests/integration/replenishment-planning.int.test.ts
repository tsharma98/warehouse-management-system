import { commandResponseSchema, locationSchema, orderSchema, replenishmentPlanSchema } from '@wms/contracts';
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
  newKey,
  REPLENISHMENT_INVARIANTS,
  replenishmentTasks,
  setupReplenishmentWorld,
  totalPhysical,
  type ReplenishmentWorld,
} from '../helpers/replenishment.js';

/** REP-02: deterministic min-max and demand planning (D-052). Planning never moves stock. */
describe('REP-02 replenishment planning', () => {
  let db: DataSource, owner: DataSource, w: ReplenishmentWorld;
  beforeAll(async () => {
    db = createTestDataSource('runtime');
    owner = createTestDataSource('migrator');
    await Promise.all([db.initialize(), owner.initialize()]);
  });
  afterAll(async () => { await Promise.all([db.destroy(), owner.destroy()]); });
  beforeEach(async () => { w = await setupReplenishmentWorld(db, owner); });
  const invariants = () => expectInventoryInvariants(owner, [...ORDER_INVARIANTS, ...REPLENISHMENT_INVARIANTS]);
  afterEach(invariants);

  const early = new Date('2026-12-01T00:00:00Z');
  const later = new Date('2026-12-05T00:00:00Z');
  const pendingAt = async (locationId: string) => (await w.rep.locations()).find((l) => l.id === locationId);
  async function movements() {
    const [row] = await owner.query<{ n: number }[]>(`SELECT count(*)::int AS n FROM wms.inventory_movements`);
    return row!.n;
  }

  it('is inactive under direct picking: the command is refused and the preview explains why', async () => {
    const settings = await w.rep.settings();
    await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    expect200(await w.rep.configure('DIRECT', settings.version + 1));
    const refused = await w.rep.plan();
    expect(refused.status).toBe(409);
    expect(errorOf(refused).message).toMatch(/direct picking/);
    const preview = await w.rep.preview();
    expect(preview).toMatchObject({ pickingStrategy: 'DIRECT', applied: false, createdTaskIds: [] });
    expect(preview.policies).toMatchObject([{ status: 'INACTIVE' }]);
    expect(await replenishmentTasks(owner)).toEqual([]);
  });

  it('min-max: a pick face below its minimum gets one task toward the maximum, without moving stock', async () => {
    await w.place(w.pick, w.rice.id, 10);
    const reserve = await w.place(w.reserve1, w.rice.id, 200);
    await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    const before = { physical: await totalPhysical(owner), movements: await movements() };

    const preview = await w.rep.preview();
    expect(preview.policies[0]).toMatchObject({ status: 'PLANNED', trigger: 'MIN_MAX', projectedUnits: 10, neededUnits: 40, plannedUnits: 40, roomUnits: 40 });
    expect(preview.policies[0]!.moves).toMatchObject([{ sourceBalanceId: reserve.balanceId, quantity: 40, taskId: null }]);
    expect(await replenishmentTasks(owner)).toEqual([]); // the preview wrote nothing

    const key = newKey();
    const res = await w.rep.plan(null, key);
    const plan = replenishmentPlanSchema.parse(commandResponseSchema.parse(res.body).result);
    expect(plan).toMatchObject({ applied: true, createdTaskIds: [expect.any(String)] });
    expect(plan.policies[0]!.explanation).toMatch(/below the minimum 20/);
    const [task] = await replenishmentTasks(owner);
    expect(task).toMatchObject({ status: 'OPEN', planned: 40, source_balance_id: reserve.balanceId, destination_location_id: w.pick.id, replenishment_trigger: 'MIN_MAX', assignee_user_id: null });
    expect(task!.replenishment_basis).toMatchObject({ minQuantity: 20, maxQuantity: 50, projectedUnits: 10, neededUnits: 40, cause: 'MANAGER', automatic: false });
    // Claims only: pending incoming at the face, a source claim on the reserve; physical stock untouched.
    expect(await totalPhysical(owner)).toBe(before.physical);
    expect(await movements()).toBe(before.movements);
    expect(locationSchema.parse((await w.catalog.get(`/locations/${w.pick.id}`)).body).load).toMatchObject({ physicalUnits: 10, pendingIncomingUnits: 40 });
    const [claim] = await owner.query<{ n: number }[]>(`SELECT sum(planned - confirmed - closed_short)::int AS n FROM wms.tasks WHERE source_balance_id = $1 AND status = 'OPEN'`, [reserve.balanceId]);
    expect(claim!.n).toBe(40);
    // Same key: replay. New key: incoming work already covers the need, nothing new.
    expect(commandResponseSchema.parse((await w.rep.plan(null, key)).body).replayed).toBe(true);
    const again = await w.rep.planned();
    expect(again.createdTaskIds).toEqual([]);
    expect(again.policies[0]).toMatchObject({ status: 'NOT_NEEDED', projectedUnits: 50, incomingUnits: 40 });
    expect(await replenishmentTasks(owner)).toHaveLength(1);
    expect(await owner.query(`SELECT count(*)::int AS n FROM wms.audit_events WHERE action = 'replenishment.plan'`)).toEqual([{ n: 2 }]);
    expect(await pendingAt(w.pick.id)).toMatchObject({ skuCodes: ['RICE'] });
  });

  it('takes reserve sources in FIFO order, splits across balances and reports the shortage without impossible work', async () => {
    const older = await w.place(w.reserve2, w.rice.id, 15, { receivedAt: early });
    const newer = await w.place(w.reserve1, w.rice.id, 10, { receivedAt: later });
    await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    const plan = await w.rep.planned();
    expect(plan.policies[0]).toMatchObject({ status: 'PARTIAL', neededUnits: 50, plannedUnits: 25, shortageUnits: 25 });
    expect(plan.policies[0]!.moves.map((m) => [m.sourceBalanceId, m.quantity])).toEqual([[older.balanceId, 15], [newer.balanceId, 10]]);
    expect(plan.policies[0]!.explanation).toMatch(/25 short/);
    expect((await replenishmentTasks(owner)).map((t) => t.planned).sort()).toEqual([10, 15]);
    // Nothing left in reserve: a second run finds the need covered by incoming work (level 25 >= 20).
    expect((await w.rep.planned()).createdTaskIds).toEqual([]);
  });

  it('never replenishes from held or expired reserve stock, and takes eligible batches FEFO', async () => {
    await w.place(w.cold1, w.milk.id, 30, { batchCode: 'OLD', expiryDate: '2026-12-15' }); // expires today: ineligible
    await w.place(w.cold1, w.milk.id, 30, { batchCode: 'HOLD', expiryDate: '2026-12-20', condition: 'QC_HOLD' });
    await w.place(w.cold2, w.milk.id, 40, { batchCode: 'B2', expiryDate: '2027-01-10' });
    await w.place(w.cold2, w.milk.id, 20, { batchCode: 'B3', expiryDate: '2026-12-28' });
    await dedicate(w, w.coldPick, w.milk.id, { min: 10, max: 60 });
    const plan = await w.rep.planned();
    expect(plan.policies[0]!.moves.map((m) => [m.batchCode, m.quantity])).toEqual([['B3', 20], ['B2', 40]]);
    expect(plan.policies[0]).toMatchObject({ status: 'PLANNED', plannedUnits: 60 });
    expect(plan.skus[0]).toMatchObject({ reserveAvailableUnits: 60 });
  });

  it('demand: open orders above the minimum still trigger replenishment of the shortfall only', async () => {
    await w.place(w.pick, w.rice.id, 30);
    await w.place(w.reserve1, w.rice.id, 200);
    await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    expect((await w.rep.preview()).policies[0]).toMatchObject({ status: 'NOT_NEEDED' });
    await w.rep.order([{ skuId: w.rice.id, quantity: 45 }]);
    const plan = await w.rep.planned();
    expect(plan.skus[0]).toMatchObject({ unbackedDemandUnits: 45, pickFaceAvailableUnits: 30, shortfallUnits: 15, exceedsPickFaceCapacity: false });
    expect(plan.policies[0]).toMatchObject({ status: 'PLANNED', trigger: 'DEMAND', thresholdTriggered: false, demandTriggered: true, plannedUnits: 15 });
    expect(plan.policies[0]!.explanation).toMatch(/Open demand of 45/);
  });

  it('both triggers produce one task, bounded by room; an oversized order line is flagged', async () => {
    await w.place(w.pick, w.rice.id, 10);
    await w.place(w.reserve1, w.rice.id, 200);
    await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    await w.rep.order([{ skuId: w.rice.id, quantity: 55 }]);
    const plan = await w.rep.planned();
    expect(plan.policies[0]).toMatchObject({ trigger: 'MIN_MAX_AND_DEMAND', neededUnits: 45, roomUnits: 40, plannedUnits: 40, status: 'PLANNED' });
    expect(plan.policies[0]!.explanation).toMatch(/one need covers both/);
    expect(plan.policies[0]!.explanation).toMatch(/Bounded by room for 40/);
    expect(plan.skus[0]).toMatchObject({ largestLineUnits: 55, pickFaceMaximumUnits: 50, exceedsPickFaceCapacity: true });
    expect(await replenishmentTasks(owner)).toHaveLength(1);
  });

  it('existing incoming replenishment prevents duplicate planning for new demand', async () => {
    await w.place(w.pick, w.rice.id, 10);
    await w.place(w.reserve1, w.rice.id, 200);
    await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    await w.rep.planned(); // +40 incoming
    await w.rep.order([{ skuId: w.rice.id, quantity: 45 }]);
    const plan = await w.rep.planned();
    expect(plan.skus[0]).toMatchObject({ unbackedDemandUnits: 45, pickFaceAvailableUnits: 10, pickFaceIncomingUnits: 40, shortfallUnits: 0 });
    expect(plan.createdTaskIds).toEqual([]);
    expect(await replenishmentTasks(owner)).toHaveLength(1);
  });

  it('a full pick face waits (NO_ROOM) instead of overfilling: reserved stock still occupies it', async () => {
    await w.place(w.pick, w.rice.id, 50, { receivedAt: early });
    await w.place(w.reserve1, w.rice.id, 200, { receivedAt: later });
    const order = await w.rep.order([{ skuId: w.rice.id, quantity: 45 }]);
    // Direct picking reserves FIFO: the older pick-face stock backs the order.
    expect(orderSchema.parse(commandResponseSchema.parse((await w.mgr.post(`/orders/${order.id}/reserve`, { expectedVersion: order.version })).body).result).lifecycle).toBe('RESERVED');
    await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    const plan = await w.rep.planned();
    expect(plan.policies[0]).toMatchObject({ availableUnits: 5, projectedUnits: 5, thresholdTriggered: true, roomUnits: 0, plannedUnits: 0, status: 'NO_ROOM' });
    expect(plan.policies[0]!.explanation).toMatch(/no room now/);
    expect(await replenishmentTasks(owner)).toEqual([]);
  });

  it('respects a unit capacity lowered below the policy maximum', async () => {
    await w.place(w.reserve1, w.rice.id, 200);
    const policy = await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    const pick = (await w.rep.locations()).find((l) => l.id === w.pick.id)!;
    expect200(await w.catalog.put(`/locations/${w.pick.id}`, {
      expectedVersion: pick.version, type: 'STORAGE', active: true, blocked: false, capabilities: [], unitCapacity: 30, maxWeightG: null,
      spatial: { x: null, y: null, z: null, width: null, height: null, depth: null, aisle: null, rack: null, level: null },
    }));
    const plan = await w.rep.planned();
    expect(plan.policies[0]).toMatchObject({ policyId: policy.id, neededUnits: 50, roomUnits: 30, plannedUnits: 30 });
  });

  it('switches off a trigger per policy and leaves disabled policies inactive', async () => {
    await w.place(w.reserve1, w.rice.id, 200);
    const policy = await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 }, { thresholdEnabled: false, demandEnabled: true });
    expect((await w.rep.preview()).policies[0]).toMatchObject({ status: 'NOT_NEEDED', thresholdTriggered: false });
    expect200(await w.rep.updatePolicy(policy.id, { expectedVersion: 1, minQuantity: 20, maxQuantity: 50, enabled: false, thresholdEnabled: true, demandEnabled: true }));
    expect((await w.rep.preview()).policies[0]).toMatchObject({ status: 'INACTIVE', explanation: 'The policy is disabled.' });
    expect((await w.rep.planned()).createdTaskIds).toEqual([]);
  });

  it('serializes concurrent planning: two runs never claim the same need twice', async () => {
    await w.place(w.pick, w.rice.id, 10);
    await w.place(w.reserve1, w.rice.id, 200);
    await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    const barrier = await holdLock(owner, 'SELECT id FROM wms.warehouses WHERE id=$1 FOR UPDATE', [w.fixtures.warehouseId]);
    try {
      const first = track(w.rep.plan());
      await lockWaiters(db, 1, [first]);
      const second = track(w.rep.plan());
      await lockWaiters(db, 2, [first, second]);
      await release(barrier, 'commit');
      const results = await Promise.all([first.promise, second.promise]);
      expect(results.map((r) => r.status)).toEqual([200, 200]);
      const created = results.map((r) => replenishmentPlanSchema.parse(commandResponseSchema.parse(r.body).result).createdTaskIds.length);
      expect(created.sort()).toEqual([0, 1]);
    } finally {
      await release(barrier, 'rollback');
    }
    const tasks = await replenishmentTasks(owner);
    expect(tasks.map((t) => t.planned)).toEqual([40]);
  });

  it('is manager-only', async () => {
    await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    expect((await w.wrep.plan()).status).toBe(403);
    expect((await w.wrk.get('/replenishment/plan')).status).toBe(403);
    expect((await w.wrk.get('/replenishment')).status).toBe(403);
  });
});
