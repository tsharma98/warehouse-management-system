import { randomUUID } from 'node:crypto';
import {
  EMPTY_SPATIAL,
  locationListSchema,
  locationSchema,
  skuListSchema,
  skuSchema,
  zoneListSchema,
  zoneSchema,
  type Location,
  type Sku,
  type Zone,
} from '@wms/contracts';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDataSource } from '../../src/db/data-source.js';
import { resolveLocationScan, resolveSkuScan } from '../../src/modules/catalog/scan.js';
import { createCommandRunner, type CommandRunner } from '../../src/modules/operations/run-command.js';
import { buildApp, cookieHeader, errorOf, ORIGIN } from '../helpers/app.js';
import { createTestDataSource, isolatedTestUrl, truncateAll } from '../helpers/database.js';
import { PASSWORDS, seedFixtures, type Fixtures } from '../helpers/fixtures.js';
import { catalogApi, FixedClock, insertTask, placeStock, runTestCommand, signInActor, type Actor, type CatalogApi } from '../helpers/inventory.js';
import { expectInventoryInvariants } from '../helpers/inventory-oracle.js';
import { holdLock, lockWaiters, release, track } from '../helpers/locks.js';

/**
 * INV-CORE master data over HTTP (FR-001, FR-023, FR-024; AT-04 configuration side, AT-24; BP-03),
 * with the per-handler idempotency, rollback, authorization and concurrency evidence that D-033
 * requires for every business command.
 */

const NOW = '2026-12-15T06:00:00.000Z';

describe('master data commands and queries', () => {
  let runtime: DataSource;
  let owner: DataSource;
  let observer: DataSource;
  let fixtures: Fixtures;
  let clock: FixedClock;
  let app: Express;
  let runner: CommandRunner;
  let manager: Actor;
  let worker: Actor;
  let otherManager: Actor;
  let api: CatalogApi;

  beforeAll(async () => {
    runtime = createDataSource({ url: isolatedTestUrl('TEST_DATABASE_URL'), ssl: false, poolMax: 10 }, 'wms-test-catalog');
    owner = createTestDataSource('migrator');
    observer = createTestDataSource('runtime');
    await Promise.all([runtime.initialize(), owner.initialize(), observer.initialize()]);
  });
  afterAll(async () => {
    await Promise.all([runtime.destroy(), owner.destroy(), observer.destroy()]);
  });
  beforeEach(async () => {
    await truncateAll(owner);
    fixtures = await seedFixtures(runtime);
    clock = new FixedClock(new Date(NOW));
    app = buildApp(runtime, {}, clock);
    runner = createCommandRunner({ dataSource: runtime, clock });
    manager = await signInActor(app, runtime, 'manager', PASSWORDS.manager);
    worker = await signInActor(app, runtime, 'worker', PASSWORDS.worker);
    otherManager = await signInActor(app, runtime, 'other-manager', PASSWORDS.otherManager);
    api = catalogApi(app, fixtures.warehouseId, manager.token);
  });

  const count = async (table: string) => (await owner.query<{ n: number }[]>(`SELECT count(*)::int AS n FROM wms.${table}`))[0]!.n;
  const audits = (entityId: string) =>
    owner.query<{ action: string; before: unknown; after: unknown }[]>(
      `SELECT action, before, after FROM wms.audit_events WHERE entity_id = $1 ORDER BY created_at`,
      [entityId],
    );
  const resultOf = <T>(res: Response, schema: { parse(value: unknown): T }) => schema.parse(api.body(res).result);
  const locationBody = (zoneId: string, code: string, extra: object = {}) => ({
    zoneId,
    code,
    type: 'STORAGE',
    blocked: false,
    capabilities: [],
    unitCapacity: null,
    maxWeightG: null,
    spatial: EMPTY_SPATIAL,
    ...extra,
  });
  const updateOf = (location: Location, changes: object = {}) => ({
    type: location.type,
    active: location.active,
    blocked: location.blocked,
    capabilities: location.capabilities,
    unitCapacity: location.unitCapacity,
    maxWeightG: location.maxWeightG,
    spatial: location.spatial,
    expectedVersion: location.version,
    ...changes,
  });
  const skuUpdateOf = (sku: Sku, changes: object = {}) => ({
    name: sku.name,
    batchTracked: sku.batchTracked,
    expiryTracked: sku.expiryTracked,
    requiredCapabilities: sku.requiredCapabilities,
    unitWeightG: sku.unitWeightG,
    unitCost: sku.unitCost,
    identifiers: sku.identifiers,
    active: sku.active,
    expectedVersion: sku.version,
    ...changes,
  });

  describe('zones', () => {
    it('creates, lists and renames a zone with audit and optimistic versions', async () => {
      const created = await api.post('/zones', { code: 'chill', name: 'Chilled' });
      expect(created.status).toBe(201);
      const zone = resultOf(created, zoneSchema);
      expect(zone).toMatchObject({ code: 'CHILL', name: 'Chilled', locationCount: 0, version: 1 });

      const renamed = await api.put(`/zones/${zone.id}`, { name: 'Chilled room', expectedVersion: 1 });
      expect(renamed.status).toBe(200);
      expect(resultOf(renamed, zoneSchema)).toMatchObject({ name: 'Chilled room', version: 2 });

      const stale = await api.put(`/zones/${zone.id}`, { name: 'Again', expectedVersion: 1 });
      expect(stale.status).toBe(409);
      expect(errorOf(stale).code).toBe('STALE_VERSION');

      const list = zoneListSchema.parse((await api.get('/zones')).body);
      expect(list.items).toEqual([{ ...zone, name: 'Chilled room', version: 2 }]);
      expect(await audits(zone.id)).toEqual([
        { action: 'zone.create', before: null, after: expect.objectContaining({ code: 'CHILL' }) as unknown },
        { action: 'zone.update', before: { name: 'Chilled' }, after: { name: 'Chilled room' } },
      ]);
    });

    it('rejects duplicate codes and case-insensitive duplicate names', async () => {
      await api.zone('A', 'Ambient');
      for (const body of [{ code: 'a', name: 'Other' }, { code: 'B', name: 'AMBIENT' }]) {
        const res = await api.post('/zones', body);
        expect(res.status).toBe(409);
        expect(errorOf(res).code).toBe('ALREADY_EXISTS');
      }
      expect(await count('zones')).toBe(1);
    });

    it('validates input with 400 and writes nothing', async () => {
      for (const body of [{ code: '', name: 'x' }, { code: 'A B', name: 'x' }, { code: 'A', name: '  ' }, { code: 'A', name: 'x', extra: 1 }]) {
        const res = await api.post('/zones', body);
        expect(res.status).toBe(400);
        expect(errorOf(res).code).toBe('VALIDATION_FAILED');
      }
      expect(await count('zones')).toBe(0);
      expect(await count('operations')).toBe(0);
    });
  });

  describe('idempotency and atomicity per handler (AT-14, AT-16)', () => {
    it('replays the same request once and rejects a changed payload under the same key', async () => {
      const key = randomUUID();
      const first = await api.post('/zones', { code: 'Z1', name: 'One' }, key);
      const again = await api.post('/zones', { code: 'Z1', name: 'One' }, key);
      expect(first.status).toBe(201);
      expect(again.status).toBe(201);
      expect(api.body(again)).toEqual({ ...api.body(first), replayed: true });
      const changed = await api.post('/zones', { code: 'Z1', name: 'Changed' }, key);
      expect(changed.status).toBe(409);
      expect(errorOf(changed).code).toBe('IDEMPOTENCY_CONFLICT');
      const otherCommand = await api.post('/skus', { code: 'Z1', name: 'x', batchTracked: false, expiryTracked: false, requiredCapabilities: [], unitWeightG: null, unitCost: null, identifiers: [] }, key);
      expect(otherCommand.status).toBe(409);
      expect(errorOf(otherCommand).code).toBe('IDEMPOTENCY_CONFLICT');
      expect(await count('zones')).toBe(1);
      expect(await count('skus')).toBe(0);
      expect(await count('operations')).toBe(1);
    });

    it('records nothing for a rejected command: no row, audit or operation change', async () => {
      await api.sku('A', { identifiers: ['111'] });
      const b = await api.sku('B');
      const before = { operations: await count('operations'), audit: await count('audit_events') };
      const res = await api.put(`/skus/${b.id}`, skuUpdateOf(b, { name: 'Renamed', identifiers: ['111'] }));
      expect(res.status).toBe(409);
      expect(errorOf(res).code).toBe('ALREADY_EXISTS');
      expect(skuSchema.parse((await api.get(`/skus/${b.id}`)).body)).toMatchObject({ name: 'SKU B', identifiers: [], version: 1 });
      expect({ operations: await count('operations'), audit: await count('audit_events') }).toEqual(before);
    });
  });

  describe('authorization (FR-012, NFR-004)', () => {
    it('refuses workers, other warehouses and anonymous callers server-side, with no effects', async () => {
      const workerApi = catalogApi(app, fixtures.warehouseId, worker.token);
      for (const res of [await workerApi.get('/zones'), await workerApi.get('/locations'), await workerApi.get('/skus')]) {
        expect(res.status).toBe(403);
      }
      const workerWrite = await workerApi.post('/zones', { code: 'W', name: 'Worker zone' });
      expect(workerWrite.status).toBe(403);
      expect(errorOf(workerWrite).code).toBe('FORBIDDEN');

      const foreign = catalogApi(app, fixtures.warehouseId, otherManager.token);
      expect((await foreign.get('/zones')).status).toBe(403);
      expect((await foreign.post('/zones', { code: 'X', name: 'X' })).status).toBe(403);

      const anonymous = await request(app).post(`/api/v1/warehouses/${fixtures.warehouseId}/zones`).set('Origin', ORIGIN).send({ code: 'Y', name: 'Y' });
      expect(anonymous.status).toBe(401);
      const crossSite = await request(app)
        .post(`/api/v1/warehouses/${fixtures.warehouseId}/zones`)
        .set('Origin', 'https://evil.example')
        .set('Cookie', cookieHeader(manager.token))
        .set('Idempotency-Key', randomUUID())
        .send({ code: 'Y', name: 'Y' });
      expect(crossSite.status).toBe(403);
      const noKey = await request(app)
        .post(`/api/v1/warehouses/${fixtures.warehouseId}/zones`)
        .set('Origin', ORIGIN)
        .set('Cookie', cookieHeader(manager.token))
        .send({ code: 'Y', name: 'Y' });
      expect(noKey.status).toBe(400);
      expect(await count('zones')).toBe(0);
      expect(await count('operations')).toBe(0);
    });

    it('cannot reference another warehouse’s entities (404, nothing written)', async () => {
      const otherApi = catalogApi(app, fixtures.otherWarehouseId, otherManager.token);
      const foreignZone = await otherApi.zone('F');
      const res = await api.post('/locations', locationBody(foreignZone.id, 'L1'));
      expect(res.status).toBe(404);
      const foreignSku = await otherApi.sku('FOREIGN');
      expect((await api.get(`/skus/${foreignSku.id}`)).status).toBe(404);
      expect((await api.put(`/skus/${foreignSku.id}`, skuUpdateOf(foreignSku))).status).toBe(404);
      expect((await api.put(`/zones/${foreignZone.id}`, { name: 'Hijack', expectedVersion: 1 })).status).toBe(404);
      expect((await owner.query<{ name: string }[]>(`SELECT name FROM wms.zones WHERE id = $1`, [foreignZone.id]))[0]).toEqual({ name: 'Zone F' });
      expect(await count('locations')).toBe(0);
    });
  });

  describe('locations', () => {
    let zone: Zone;
    beforeEach(async () => {
      zone = await api.zone('Z');
    });

    it('configures and retrieves spatial metadata, capacity, weight and capabilities (AT-24)', async () => {
      const spatial = { x: '12.5', y: '-3', z: '0.000', width: '1.20', height: '2', depth: '0.8', aisle: 'A1', rack: 'R2', level: 'L3' };
      const created = await api.post(
        '/locations',
        locationBody(zone.id, 'chl-01', { capabilities: ['chilled', 'CHILLED', 'AMBIENT'], unitCapacity: 100, maxWeightG: 100_000, spatial }),
      );
      expect(created.status).toBe(201);
      const location = resultOf(created, locationSchema);
      const expected = {
        code: 'CHL-01',
        zoneCode: 'Z',
        type: 'STORAGE',
        active: true,
        blocked: false,
        capabilities: ['AMBIENT', 'CHILLED'],
        unitCapacity: 100,
        maxWeightG: 100_000,
        spatial: { x: '12.5', y: '-3', z: '0', width: '1.2', height: '2', depth: '0.8', aisle: 'A1', rack: 'R2', level: 'L3' },
        load: { physicalUnits: 0, unidentifiedUnits: 0, pendingIncomingUnits: 0, effectiveUnits: 0, physicalWeightG: 0, pendingIncomingWeightG: 0, effectiveWeightG: 0, skuCount: 0 },
        version: 1,
      };
      expect(location).toMatchObject(expected);
      expect(locationSchema.parse((await api.get(`/locations/${location.id}`)).body)).toEqual(location);
      const list = await api.get('/locations?type=STORAGE&q=chl');
      expect(list.body).toMatchObject({ items: [expected], page: { limit: 50, offset: 0, total: 1 } });
      expect(locationListSchema.parse((await api.get('/locations?type=PACKING')).body).page.total).toBe(0);
    });

    it('validates location input (400) and code uniqueness (409)', async () => {
      const invalid = [
        { unitCapacity: 0 },
        { unitCapacity: 1.5 },
        { maxWeightG: -1 },
        { capabilities: ['not a tag'] },
        { type: 'ROOF' },
        { spatial: { ...EMPTY_SPATIAL, width: '0' } },
        { spatial: { ...EMPTY_SPATIAL, x: '1.2345' } },
      ];
      for (const extra of invalid) expect((await api.post('/locations', locationBody(zone.id, 'L1', extra))).status).toBe(400);
      await api.location(zone.id, 'L1');
      const duplicate = await api.post('/locations', locationBody(zone.id, 'l1'));
      expect(duplicate.status).toBe(409);
      expect(errorOf(duplicate).code).toBe('ALREADY_EXISTS');
      expect(await count('locations')).toBe(1);
    });

    it('serializes concurrent creates of one code: exactly one succeeds', async () => {
      const blocker = await holdLock(owner, 'SELECT id FROM wms.warehouses WHERE id = $1 FOR UPDATE', [fixtures.warehouseId]);
      let responses: Response[];
      try {
        const pending = Array.from({ length: 4 }, () => track(api.post('/locations', locationBody(zone.id, 'RACE'))));
        await lockWaiters(observer, 4, pending);
        await release(blocker, 'commit');
        responses = await Promise.all(pending.map((item) => item.promise));
      } finally {
        await release(blocker, 'rollback');
      }
      expect(responses.map((res) => res.status).sort()).toEqual([201, 409, 409, 409]);
      expect(await count('locations')).toBe(1);
    });
  });

  describe('scan resolution', () => {
    it('resolves codes and identifiers case-insensitively and keeps them unambiguous', async () => {
      const zone = await api.zone('Z');
      const location = await api.location(zone.id, 'A-01');
      const milk = await api.sku('MILK-1L', { identifiers: ['8901234567890', 'milk-carton'] });
      expect(milk.identifiers).toEqual(['8901234567890', 'MILK-CARTON']);
      expect(await resolveSkuScan(runtime.manager, fixtures.warehouseId, ' 8901234567890 ')).toEqual({ id: milk.id, code: 'MILK-1L' });
      expect(await resolveSkuScan(runtime.manager, fixtures.warehouseId, 'milk-1l')).toEqual({ id: milk.id, code: 'MILK-1L' });
      expect(await resolveSkuScan(runtime.manager, fixtures.warehouseId, 'unknown')).toBeUndefined();
      expect(await resolveLocationScan(runtime.manager, fixtures.warehouseId, 'a-01')).toEqual({ id: location.id, code: 'A-01' });
      expect(await resolveLocationScan(runtime.manager, fixtures.otherWarehouseId, 'A-01')).toBeUndefined();

      for (const [path, body] of [
        ['/skus', { code: '8901234567890' }],
        ['/skus', { code: 'RICE', identifiers: ['MILK-1L'] }],
        ['/skus', { code: 'RICE', identifiers: ['MILK-CARTON'] }],
        ['/skus', { code: 'RICE', identifiers: ['RICE'] }],
      ] as const) {
        const res = await api.post(path, { name: 'x', batchTracked: false, expiryTracked: false, requiredCapabilities: [], unitWeightG: null, unitCost: null, identifiers: [], ...body });
        expect(res.status).toBe(409);
        expect(errorOf(res).code).toBe('ALREADY_EXISTS');
      }
      // A removed identifier is deactivated (kept for history) and can then be reused.
      const updated = resultOf(await api.put(`/skus/${milk.id}`, skuUpdateOf(milk, { identifiers: ['8901234567890'] })), skuSchema);
      expect(updated.identifiers).toEqual(['8901234567890']);
      const rice = await api.sku('RICE', { identifiers: ['MILK-CARTON'] });
      expect(await resolveSkuScan(runtime.manager, fixtures.warehouseId, 'milk-carton')).toEqual({ id: rice.id, code: 'RICE' });
      expect(await count('sku_identifiers')).toBe(3);
    });
  });

  describe('configuration changes keep stock and claims valid (BP-03)', () => {
    let zone: Zone;
    const place = (skuId: string, locationId: string, quantity: number, extra: object = {}) =>
      placeStock(runner, fixtures.warehouseId, manager, { skuId, locationId, quantity, ...extra });

    beforeEach(async () => {
      zone = await api.zone('Z');
    });

    it('location: capacity, capability and weight cannot be tightened below what is stored or incoming', async () => {
      const milk = await api.sku('MILK', { requiredCapabilities: ['CHILLED'], unitWeightG: 1_000 });
      let location = await api.location(zone.id, 'CHL', { capabilities: ['CHILLED'], unitCapacity: 100, maxWeightG: 100_000 });
      await place(milk.id, location.id, 60);
      const other = await api.location(zone.id, 'EMPTY', { capabilities: ['CHILLED'], unitCapacity: 100 });
      // A pending incoming claim (an open putaway-like task) counts like stock.
      await runTestCommand(runner, fixtures.warehouseId, manager, (ctx) =>
        insertTask(ctx, { type: 'PUTAWAY', skuId: milk.id, destinationLocationId: other.id, planned: 30 }),
      );

      const rejections: [Location, object, string][] = [
        [location, { unitCapacity: 59 }, 'CAPACITY_EXCEEDED'],
        [other, { unitCapacity: 29 }, 'CAPACITY_EXCEEDED'],
        [location, { capabilities: [] }, 'INCOMPATIBLE_LOCATION'],
        [other, { capabilities: ['AMBIENT'] }, 'INCOMPATIBLE_LOCATION'],
        [location, { maxWeightG: 59_999 }, 'WEIGHT_EXCEEDED'],
        [location, { active: false }, 'IN_USE'],
        [location, { type: 'PACKING' }, 'IN_USE'],
        [other, { active: false }, 'IN_USE'],
      ];
      for (const [target, changes, code] of rejections) {
        const res = await api.put(`/locations/${target.id}`, updateOf(target, changes));
        expect(res.status, JSON.stringify(changes)).toBe(409);
        expect(errorOf(res).code).toBe(code);
      }

      // Relaxing, exact fits, blocking and spatial metadata are allowed and leave stock untouched (AT-24).
      for (const changes of [{ unitCapacity: 60 }, { maxWeightG: 60_000 }, { capabilities: ['CHILLED', 'FROZEN'] }, { blocked: true }, { spatial: { ...EMPTY_SPATIAL, x: '1', aisle: 'B' } }]) {
        const res = await api.put(`/locations/${location.id}`, updateOf(location, changes));
        expect(res.status, JSON.stringify(changes)).toBe(200);
        location = resultOf(res, locationSchema);
      }
      expect(location).toMatchObject({ unitCapacity: 60, maxWeightG: 60_000, blocked: true, version: 6, load: { physicalUnits: 60, effectiveWeightG: 60_000 } });
      expect(location.spatial).toEqual({ ...EMPTY_SPATIAL, x: '1', aisle: 'B' });
      expect(await audits(location.id)).toHaveLength(6);
      await expectInventoryInvariants(owner);
    });

    it('location: a weight limit cannot be added over stock of unknown weight', async () => {
      const detergent = await api.sku('DETERGENT', { unitWeightG: null });
      const location = await api.location(zone.id, 'AMB');
      await place(detergent.id, location.id, 5);
      const res = await api.put(`/locations/${location.id}`, updateOf(location, { maxWeightG: 1_000_000 }));
      expect(res.status).toBe(409);
      expect(errorOf(res).code).toBe('WEIGHT_UNKNOWN');
    });

    it('SKU: tracking, capabilities, weight and deactivation respect existing layers, stock and claims', async () => {
      const milk = await api.sku('MILK', { batchTracked: true, expiryTracked: true, requiredCapabilities: ['CHILLED'], unitWeightG: 1_000 });
      const location = await api.location(zone.id, 'CHL', { capabilities: ['CHILLED'], maxWeightG: 100_000 });
      await place(milk.id, location.id, 60, { batchCode: 'B1', expiryDate: '2027-01-31' });

      const rejections: [object, string][] = [
        [{ batchTracked: false }, 'IN_USE'],
        [{ expiryTracked: false }, 'IN_USE'],
        [{ requiredCapabilities: ['CHILLED', 'FROZEN'] }, 'INCOMPATIBLE_LOCATION'],
        [{ unitWeightG: 1_700 }, 'WEIGHT_EXCEEDED'],
        [{ unitWeightG: null }, 'WEIGHT_UNKNOWN'],
        [{ active: false }, 'IN_USE'],
      ];
      for (const [changes, code] of rejections) {
        const res = await api.put(`/skus/${milk.id}`, skuUpdateOf(milk, changes));
        expect(res.status, JSON.stringify(changes)).toBe(409);
        expect(errorOf(res).code).toBe(code);
      }
      const ok = await api.put(`/skus/${milk.id}`, skuUpdateOf(milk, { unitWeightG: 1_600, unitCost: '42.1250', requiredCapabilities: [] }));
      expect(ok.status).toBe(200);
      expect(resultOf(ok, skuSchema)).toMatchObject({ unitWeightG: 1_600, unitCost: '42.125', requiredCapabilities: [], version: 2 });

      // An unused SKU can change tracking and be deactivated.
      const fresh = await api.sku('FRESH', { batchTracked: true });
      const changed = await api.put(`/skus/${fresh.id}`, skuUpdateOf(fresh, { batchTracked: false, active: false }));
      expect(resultOf(changed, skuSchema)).toMatchObject({ batchTracked: false, active: false });
      expect(skuListSchema.parse((await api.get('/skus?active=true')).body).page.total).toBe(1);
      await expectInventoryInvariants(owner);
    });
  });
});
