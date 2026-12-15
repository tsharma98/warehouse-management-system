import { commandResponseSchema, EMPTY_SPATIAL, orderSchema } from '@wms/contracts';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDataSource } from '../helpers/database.js';
import { dedicate, expect200, replenishmentTasks, setupReplenishmentWorld, totalPhysical, type ReplenishmentWorld } from '../helpers/replenishment.js';

describe('INT-02 R01: configured capacity and waiting-order progression', () => {
  let db: DataSource, owner: DataSource, w: ReplenishmentWorld;
  beforeAll(async () => { db = createTestDataSource('runtime'); owner = createTestDataSource('migrator'); await Promise.all([db.initialize(), owner.initialize()]); });
  afterAll(async () => { await Promise.all([db.destroy(), owner.destroy()]); });
  beforeEach(async () => { w = await setupReplenishmentWorld(db, owner); });
  async function changeFace(values: { unitCapacity?: number; maxWeightG?: number | null }) {
    const current = (await w.rep.locations()).find(l => l.id === w.pick.id)!;
    return w.catalog.put(`/locations/${w.pick.id}`, { expectedVersion: current.version, type: 'STORAGE', active: true, blocked: false, capabilities: [], unitCapacity: values.unitCapacity ?? 60, maxWeightG: values.maxWeightG ?? null, spatial: EMPTY_SPATIAL });
  }
  async function order(quantity: number, instant: string) {
    w.clock.set(instant); const o = await w.rep.order([{ skuId: w.rice.id, quantity }]);
    const r = expect200(await w.mgr.post(`/orders/${o.id}/reserve`, { expectedVersion: o.version }));
    expect(commandResponseSchema.parse(r.body).outcome).toBe('HELD'); return o;
  }
  const currentOrder = async (id: string) => orderSchema.parse(expect200(await w.mgr.get(`/orders/${id}`)).body);
  const confirmRice = (taskId: string, quantity: number) => w.wrk.confirm(taskId, { type: 'REPLENISHMENT', quantity, sourceLocationScan: 'R-1', skuScan: 'RICE', batchScan: null, destinationLocationScan: 'P-1' });
  it.each(['unit', 'weight'] as const)('a hard %s limit below policy max must not let an impossible order block a feasible waiting order', async limit => {
    await w.place(w.reserve1, w.rice.id, 200);
    await dedicate(w, w.pick, w.rice.id, { min: 0, max: 50 });
    expect200(await changeFace(limit === 'unit' ? { unitCapacity: 30 } : { maxWeightG: 30_000 }));
    const first = await order(40, '2026-12-15T06:00:00Z');
    const second = await order(10, '2026-12-15T06:01:00Z');
    const planBefore = await w.rep.preview();
    const physical = await totalPhysical(owner);
    const [task] = await replenishmentTasks(owner); expect(task!.planned).toBe(30);
    expect200(await w.mgr.assign(task!.id, w.worker.userId)); await w.wrk.startTask(task!.id);
    expect200(await confirmRice(task!.id, 30));
    const a = await currentOrder(first.id), b = await currentOrder(second.id), planAfter = await w.rep.preview();
    expect(planBefore.skus[0]).toMatchObject({ pickFaceMaximumUnits: 30, exceedsPickFaceCapacity: true });
    expect(planAfter.skus[0]).toMatchObject({ pickFaceMaximumUnits: 30, exceedsPickFaceCapacity: true });
    expect(await totalPhysical(owner)).toBe(physical);
    expect(a.lifecycle).toBe('OPEN');
    expect(b.lifecycle, 'The impossible 40-unit order must be skipped so the 10-unit order can reserve from the 30 units now present').toBe('RESERVED');
  });

 });
