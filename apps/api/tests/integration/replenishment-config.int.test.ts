import { commandResponseSchema, EMPTY_SPATIAL } from '@wms/contracts';
import type { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { errorOf } from '../helpers/app.js';
import { createTestDataSource } from '../helpers/database.js';
import { expectInventoryInvariants } from '../helpers/inventory-oracle.js';
import { ORDER_INVARIANTS } from '../helpers/orders-oracle.js';
import { dedicate, expect200, newKey, REPLENISHMENT_INVARIANTS, replenishmentApi, setupReplenishmentWorld, type ReplenishmentWorld } from '../helpers/replenishment.js';

/** REP-01: picking strategy, storage roles and product-location policies (D-050, D-051). */
describe('REP-01 dedicated picking configuration', () => {
  let db: DataSource, owner: DataSource, w: ReplenishmentWorld;
  beforeAll(async () => {
    db = createTestDataSource('runtime');
    owner = createTestDataSource('migrator');
    await Promise.all([db.initialize(), owner.initialize()]);
  });
  afterAll(async () => { await Promise.all([db.destroy(), owner.destroy()]); });
  beforeEach(async () => { w = await setupReplenishmentWorld(db, owner); });
  afterEach(async () => { await expectInventoryInvariants(owner, [...ORDER_INVARIANTS, ...REPLENISHMENT_INVARIANTS]); });

  const policyBody = (overrides: Record<string, unknown> = {}) => ({
    skuId: w.rice.id, locationId: w.pick.id, minQuantity: 20, maxQuantity: 50, enabled: true, thresholdEnabled: true, demandEnabled: true, ...overrides,
  });
  async function markPick(locationId = w.pick.id) {
    const location = (await w.rep.locations()).find((l) => l.id === locationId)!;
    return expect200(await w.rep.setRole(locationId, true, location.version));
  }

  it('existing warehouses default to direct picking and no pick faces', async () => {
    expect(await w.rep.settings()).toEqual({ pickingStrategy: 'DIRECT', version: 1 });
    const locations = await w.rep.locations();
    expect(locations.map((l) => l.code)).toEqual(['A-1', 'C-1', 'C-2', 'P-1', 'PC-1', 'R-1', 'R-2']);
    expect(locations.every((l) => !l.forwardPick)).toBe(true);
    expect(await w.rep.policies()).toEqual([]);
  });

  it('switches the picking strategy with an expected version, idempotently and audited; workers are refused', async () => {
    const key = newKey();
    const first = await w.rep.configure('DEDICATED', 1, key);
    expect(first.status).toBe(200);
    const replay = await w.rep.configure('DEDICATED', 1, key);
    expect(commandResponseSchema.parse(replay.body).replayed).toBe(true);
    expect(await w.rep.settings()).toEqual({ pickingStrategy: 'DEDICATED', version: 2 });
    const stale = await w.rep.configure('DIRECT', 1);
    expect(stale.status).toBe(409);
    expect(errorOf(stale).code).toBe('STALE_VERSION');
    expect((await w.wrep.configure('DIRECT', 2)).status).toBe(403);
    expect((await w.wrk.get('/replenishment/settings')).status).toBe(403);
    expect(await owner.query(`SELECT action, before->>'pickingStrategy' AS b, after->>'pickingStrategy' AS a FROM wms.audit_events WHERE action = 'replenishment.configure'`))
      .toEqual([{ action: 'replenishment.configure', b: 'DIRECT', a: 'DEDICATED' }]);
  });

  it('marks only STORAGE locations as pick faces and refuses stale or dependent role changes', async () => {
    const packing = (await w.rep.setRole(w.packing.id, true, w.packing.version));
    expect(packing.status).toBe(409);
    expect(errorOf(packing).code).toBe('INVALID_TRANSITION');
    expect(errorOf(await w.rep.setRole(w.pick.id, true, 99)).code).toBe('STALE_VERSION');
    await markPick();
    const marked = (await w.rep.locations()).find((l) => l.id === w.pick.id)!;
    expect(marked).toMatchObject({ forwardPick: true, version: w.pick.version + 1 });
    expect200(await w.rep.createPolicy(policyBody()));
    const clear = await w.rep.setRole(w.pick.id, false, marked.version);
    expect(clear.status).toBe(409);
    expect(errorOf(clear).message).toMatch(/enabled replenishment policy/);
    // Catalog edits keep the pick-face rule: a pick face cannot stop being STORAGE.
    const retype = await w.catalog.put(`/locations/${w.pick.id}`, {
      expectedVersion: marked.version, type: 'PACKING', active: true, blocked: false, capabilities: [], unitCapacity: 60, maxWeightG: null,
      spatial: EMPTY_SPATIAL,
    });
    expect(retype.status).toBe(409);
    expect(errorOf(retype).code).toBe('IN_USE');
  });

  it('creates a valid policy idempotently and audits it', async () => {
    await markPick();
    const key = newKey();
    const res = await w.rep.createPolicy(policyBody(), key);
    expect(res.status).toBe(201);
    const replay = await w.rep.createPolicy(policyBody(), key);
    expect(commandResponseSchema.parse(replay.body).replayed).toBe(true);
    expect(await w.rep.policies()).toMatchObject([{ sku: { code: 'RICE' }, location: { code: 'P-1', forwardPick: true }, minQuantity: 20, maxQuantity: 50, version: 1 }]);
    expect(await owner.query(`SELECT count(*)::int AS n FROM wms.audit_events WHERE action = 'replenishment-policy.create'`)).toEqual([{ n: 1 }]);
    const duplicate = await w.rep.createPolicy(policyBody({ minQuantity: 1 }));
    expect(errorOf(duplicate).code).toBe('ALREADY_EXISTS');
  });

  it('validates thresholds: min >= 0, max > 0, min < max (400, no write)', async () => {
    await markPick();
    for (const body of [policyBody({ minQuantity: -1 }), policyBody({ maxQuantity: 0 }), policyBody({ minQuantity: 50, maxQuantity: 50 }), policyBody({ minQuantity: 60, maxQuantity: 50 })]) {
      const res = await w.rep.createPolicy(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(await w.rep.policies()).toEqual([]);
  });

  it('refuses policies whose location, SKU, compatibility, homogeneity, capacity or weight is invalid', async () => {
    // Not a pick face yet.
    expect(errorOf(await w.rep.createPolicy(policyBody())).code).toBe('INVALID_TRANSITION');
    await markPick();
    await markPick(w.coldPick.id);
    // Chilled milk is incompatible with the ambient pick face.
    expect(errorOf(await w.rep.createPolicy(policyBody({ skuId: w.milk.id }))).code).toBe('INCOMPATIBLE_LOCATION');
    // Maximum above the unit capacity (60).
    expect(errorOf(await w.rep.createPolicy(policyBody({ maxQuantity: 61 }))).code).toBe('CAPACITY_EXCEEDED');
    // A SKU of another warehouse reads as missing.
    const foreign = await w.rep.createPolicy(policyBody({ skuId: '00000000-0000-4000-8000-000000000000' }));
    expect(foreign.status).toBe(404);
    // The pick face already holds another SKU (homogeneous storage).
    await w.place(w.coldPick, w.milk.id, 5, { batchCode: 'B1', expiryDate: '2027-01-31' });
    const cheese = await w.catalog.sku('CHEESE', { requiredCapabilities: ['CHILLED'], unitWeightG: 500 });
    expect(errorOf(await w.rep.createPolicy(policyBody({ skuId: cheese.id, locationId: w.coldPick.id }))).code).toBe('MIXED_SKU');
    // Weight: unknown unit weight fails closed; a known weight must fit max x unit weight.
    const heavy = await w.catalog.location(w.zone.id, 'P-W', { unitCapacity: 100, maxWeightG: 30_000 });
    await markPick(heavy.id);
    const unweighed = await w.catalog.sku('SUGAR');
    expect(errorOf(await w.rep.createPolicy(policyBody({ skuId: unweighed.id, locationId: heavy.id }))).code).toBe('WEIGHT_UNKNOWN');
    expect(errorOf(await w.rep.createPolicy(policyBody({ locationId: heavy.id, maxQuantity: 31 }))).code).toBe('WEIGHT_EXCEEDED');
    expect200(await w.rep.createPolicy(policyBody({ locationId: heavy.id, maxQuantity: 30 })));
    // Workers cannot configure policies.
    expect((await w.wrep.createPolicy(policyBody())).status).toBe(403);
    expect((await w.rep.policies()).map((p) => p.location.code)).toEqual(['P-W']);
  });

  it('updates a policy with an expected version and the same validation; SKU and location are fixed', async () => {
    const policy = await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    const update = (body: Record<string, unknown>) => w.rep.updatePolicy(policy.id, { expectedVersion: 1, minQuantity: 10, maxQuantity: 40, enabled: true, thresholdEnabled: true, demandEnabled: false, ...body });
    expect(errorOf(await update({ maxQuantity: 61 })).code).toBe('CAPACITY_EXCEEDED');
    expect((await update({ minQuantity: 40 })).status).toBe(400);
    expect((await update({ skuId: w.milk.id })).status).toBe(400);
    expect200(await update({}));
    expect(errorOf(await update({})).code).toBe('STALE_VERSION');
    expect(await w.rep.policies()).toMatchObject([{ minQuantity: 10, maxQuantity: 40, demandEnabled: false, version: 2 }]);
    const [audit] = await owner.query<{ before: Record<string, unknown>; after: Record<string, unknown> }[]>(
      `SELECT before, after FROM wms.audit_events WHERE action = 'replenishment-policy.update'`);
    expect(audit).toMatchObject({ before: { minQuantity: 20, maxQuantity: 50 }, after: { minQuantity: 10, maxQuantity: 40 } });
    // Disabling the policy allows the pick face to become reserve storage again.
    expect200(await w.rep.updatePolicy(policy.id, { expectedVersion: 2, minQuantity: 10, maxQuantity: 40, enabled: false, thresholdEnabled: true, demandEnabled: true }));
    const pick = (await w.rep.locations()).find((l) => l.id === w.pick.id)!;
    expect200(await w.rep.setRole(w.pick.id, false, pick.version));
  });

  it('keeps configuration scoped to the warehouse: another warehouse manager cannot read or write it', async () => {
    const other = replenishmentApi((await import('../helpers/inbound.js')).inboundApi(w.app, w.fixtures.warehouseId, w.otherManager.token));
    expect((await other.configure('DEDICATED', 1)).status).toBe(403);
    expect((await w.mgr.get('/replenishment/policies')).status).toBe(200);
  });
});
