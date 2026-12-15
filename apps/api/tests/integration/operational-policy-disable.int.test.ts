import { randomUUID } from 'node:crypto';
import { commandResponseSchema, EMPTY_SPATIAL, skuSchema } from '@wms/contracts';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDataSource } from '../helpers/database.js';
import { dedicate, expect200, setupReplenishmentWorld, type ReplenishmentWorld } from '../helpers/replenishment.js';

describe('INT-02 R03: authorized policy deactivation remains possible', () => {
  let db: DataSource, owner: DataSource, w: ReplenishmentWorld;
  beforeAll(async () => { db = createTestDataSource('runtime'); owner = createTestDataSource('migrator'); await Promise.all([db.initialize(), owner.initialize()]); });
  afterAll(async () => { await Promise.all([db.destroy(), owner.destroy()]); });
  beforeEach(async () => { w = await setupReplenishmentWorld(db, owner); });
  const off = { minQuantity: 20, maxQuantity: 50, enabled: false, thresholdEnabled: true, demandEnabled: true };
  it('can disable an inactive empty face, but cannot enable it until usable', async () => {
    const p = await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    const face = (await w.rep.locations()).find(l => l.id === w.pick.id)!;
    expect200(await w.catalog.put(`/locations/${face.id}`, { expectedVersion: face.version, type: 'STORAGE', active: false, blocked: false, capabilities: [], unitCapacity: 60, maxWeightG: null, spatial: EMPTY_SPATIAL }));
    const key = randomUUID();
    const r = await w.mgr.post(`/replenishment/policies/${p.id}`, { ...off, expectedVersion: p.version }, key);
    expect(r.status).toBe(200);
    expect(commandResponseSchema.parse((await w.mgr.post(`/replenishment/policies/${p.id}`, { ...off, expectedVersion: p.version }, key)).body).replayed).toBe(true);
    expect((await w.rep.updatePolicy(p.id, { ...off, enabled: true, expectedVersion: p.version + 1 })).status).toBe(409);
    expect((await w.rep.updatePolicy(p.id, { ...off, expectedVersion: p.version })).status).toBe(409);
    expect(await owner.query("SELECT id FROM wms.audit_events WHERE entity_id=$1 AND action='replenishment-policy.update'", [p.id])).toHaveLength(1);
  });
  it('can disable a policy for an inactive product when stock is absent', async () => {
    const p = await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    const sku = skuSchema.parse((await w.mgr.get(`/skus/${w.rice.id}`)).body);
    const { name, batchTracked, expiryTracked, requiredCapabilities, unitWeightG, unitCost, identifiers } = sku;
    expect200(await w.catalog.put(`/skus/${sku.id}`, { name, batchTracked, expiryTracked, requiredCapabilities, unitWeightG, unitCost, identifiers, active: false, expectedVersion: sku.version }));
    expect((await w.rep.updatePolicy(p.id, { ...off, expectedVersion: p.version })).status).toBe(200);
    expect((await w.rep.updatePolicy(p.id, { ...off, enabled: true, expectedVersion: p.version + 1 })).status).toBe(409);
  });
  it('does not release existing task claims when disabling a policy', async () => {
    await w.place(w.reserve1, w.rice.id, 100); const p = await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    const [taskId] = (await w.rep.planned()).createdTaskIds;
    expect200(await w.rep.updatePolicy(p.id, { ...off, expectedVersion: p.version }));
    expect((await w.mgr.task(taskId!))).toMatchObject({ status: 'OPEN', planned: 50, remaining: 50 });
  });
  it('keeps manager authorization and threshold validation for disabling', async () => {
    const p = await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    expect((await w.wrep.updatePolicy(p.id, { ...off, expectedVersion: p.version })).status).toBe(403);
    expect((await w.rep.updatePolicy(p.id, { ...off, minQuantity: 50, expectedVersion: p.version })).status).toBe(400);
  });
});
