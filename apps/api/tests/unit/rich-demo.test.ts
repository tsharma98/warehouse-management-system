import { describe, expect, it } from 'vitest';
import { createSkuSchema, createLocationSchema, createOrderSchema, syntheticHistorySchema } from '@wms/contracts';
import { CAP, LOCATIONS, PEOPLE, SKUS, ZONES, batchCode, isValidEan13, locationByCode, skuByCode, splitAcrossHomes } from '../../scripts/rich-demo/catalog.js';
import { populationTarget } from '../../scripts/rich-demo/target.js';
import { deterministicKey, demoBaseUrl } from '../../scripts/rich-demo/client.js';
import {
  BLOCKED, GAINS, INBOUND, NEAR_CAPACITY, demandHistory, dockFor, outboundPlan, plannedStorageLoad, storageCapacity, storedStock, targetOf,
} from '../../scripts/rich-demo/plan.js';

const count = <T>(items: T[], key: (item: T) => string) =>
  items.reduce<Record<string, number>>((acc, item) => ({ ...acc, [key(item)]: (acc[key(item)] ?? 0) + 1 }), {});

describe('rich demo catalog (DATA-01)', () => {
  it('has the agreed people, zones, locations and assortment', () => {
    expect(count(PEOPLE, (person) => person.role)).toEqual({ MANAGER: 2, WORKER: 20 });
    expect(ZONES).toHaveLength(11);
    expect(LOCATIONS).toHaveLength(116);
    expect(count(LOCATIONS, (location) => location.zone)).toEqual({ RCV: 6, QRN: 4, RSV: 20, FWD: 16, CLD: 12, CHM: 8, ELC: 12, HVY: 8, GEN: 12, PCK: 8, DSP: 10 });
    expect(SKUS).toHaveLength(74);
    expect(count(SKUS, (sku) => sku.category)).toEqual({ GRO: 12, DAI: 8, PKG: 8, BEV: 6, ELE: 10, APP: 6, CHM: 6, PCR: 6, FSH: 6, HOM: 6 });
  });

  it('uses unique codes, valid restricted-range EAN-13 barcodes and valid API payloads', () => {
    expect(new Set(SKUS.map((sku) => sku.code)).size).toBe(SKUS.length);
    expect(new Set(LOCATIONS.map((location) => location.code)).size).toBe(LOCATIONS.length);
    expect(new Set(SKUS.map((sku) => sku.barcode)).size).toBe(SKUS.length);
    for (const sku of SKUS) {
      expect(isValidEan13(sku.barcode), sku.code).toBe(true);
      expect(sku.barcode.startsWith('29')).toBe(true);
      createSkuSchema.parse({ code: sku.code, name: sku.name, batchTracked: sku.tracked, expiryTracked: sku.tracked, requiredCapabilities: sku.requiredCapabilities, unitWeightG: sku.unitWeightG, unitCost: sku.unitCost, identifiers: [sku.barcode] });
    }
    const load = plannedStorageLoad();
    for (const location of LOCATIONS) {
      const capacity = location.type === 'STORAGE' ? storageCapacity(location.code, load) : { unitCapacity: location.unitCapacity, maxWeightG: location.maxWeightG };
      createLocationSchema.parse({ zoneId: '00000000-0000-4000-8000-000000000000', code: location.code, type: location.type, blocked: false, capabilities: location.capabilities, ...capacity,
        spatial: { x: String(location.x), y: String(location.y), z: String(location.z), width: '2', height: '1', depth: '1', aisle: location.aisle, rack: location.rack, level: location.level } });
    }
  });

  it('gives every SKU compatible storage homes of its own (single-SKU storage)', () => {
    const owners = new Map<string, string>();
    for (const sku of SKUS) {
      expect(sku.homes.length).toBeGreaterThan(0);
      for (const home of sku.homes) {
        const location = locationByCode(home);
        expect(location.type).toBe('STORAGE');
        for (const capability of sku.requiredCapabilities) expect(location.capabilities, `${sku.code} in ${home}`).toContain(capability);
        expect(owners.get(home), `${home} shared`).toBeUndefined();
        owners.set(home, sku.code);
      }
      expect(locationByCode(dockFor(sku)).capabilities).toEqual(expect.arrayContaining(sku.requiredCapabilities));
    }
    // Specialized goods live only in their specialized zones.
    for (const sku of SKUS.filter((item) => item.requiredCapabilities.includes(CAP.CHILLED))) expect(sku.homes.every((home) => home.startsWith('CLD-'))).toBe(true);
    // Some storage stays empty for the demo, and blocked locations are empty ones.
    const empty = LOCATIONS.filter((location) => location.type === 'STORAGE' && !owners.has(location.code)).map((location) => location.code);
    expect(empty.length).toBeGreaterThanOrEqual(4);
    for (const code of BLOCKED) expect(empty).toContain(code);
  });

  it('fits every planned putaway into unit and weight capacity, with some locations near their limit', () => {
    const load = plannedStorageLoad();
    for (const [code, units] of load) {
      const capacity = storageCapacity(code, load);
      expect(units, code).toBeLessThanOrEqual(capacity.unitCapacity);
      const sku = SKUS.find((item) => item.homes.includes(code)) ?? skuByCode(GAINS.find((gain) => gain.location === code)!.sku);
      if (capacity.maxWeightG !== null) expect(units * sku.unitWeightG, code).toBeLessThanOrEqual(capacity.maxWeightG);
    }
    for (const code of NEAR_CAPACITY) expect(load.get(code)! / storageCapacity(code, load).unitCapacity).toBeGreaterThan(0.9);
  });

  it('creates over 150 receipt layers with valid batch codes and near-expiry stock', () => {
    const layers = INBOUND.flatMap((order) => order.lines.flatMap((line) => line.receive.map((layer) => ({ ...layer, sku: skuByCode(line.sku) }))));
    expect(layers.length).toBeGreaterThanOrEqual(150);
    for (const layer of layers) {
      expect(layer.batch === null, layer.sku.code).toBe(!layer.sku.tracked);
      expect(layer.expiresIn === null).toBe(!layer.sku.tracked);
      if (layer.batch) expect(layer.batch).toMatch(/^[A-Z0-9][A-Z0-9._/-]{0,63}$/);
    }
    expect(layers.filter((layer) => layer.expiresIn !== null && layer.expiresIn <= 14).length).toBeGreaterThanOrEqual(6);
    expect(new Set(SKUS.flatMap((sku) => sku.lots.map((lot) => batchCode(sku, lot))).filter(Boolean)).size).toBe(SKUS.filter((sku) => sku.tracked).reduce((sum, sku) => sum + sku.lots.length, 0));
    expect(INBOUND.length).toBeGreaterThanOrEqual(30);
    expect(new Set(INBOUND.map((order) => order.code)).size).toBe(INBOUND.length);
  });

  it('splits stock between pick face and reserve without losing units', () => {
    const sku = skuByCode('GRO-RICE-BAS-5K');
    expect(splitAcrossHomes(sku, 120)).toEqual([{ location: 'FWD-A01', quantity: 48 }, { location: 'RSV-A01', quantity: 72 }]);
    expect(splitAcrossHomes(skuByCode('GRO-ATTA-10K'), 60)).toEqual([{ location: 'RSV-A02', quantity: 60 }]);
  });
});

describe('rich demo outbound plan', () => {
  const plan = outboundPlan();

  it('is deterministic, mixed and valid', () => {
    expect(outboundPlan()).toEqual(plan);
    expect(plan).toHaveLength(260);
    for (const order of plan) {
      createOrderSchema.parse({ code: order.code, lines: order.lines.map(() => ({ skuId: '00000000-0000-4000-8000-000000000000', quantity: 1 })) });
      expect(order.lines.length).toBeGreaterThan(0);
      expect(new Set(order.lines.map((line) => line.sku)).size).toBe(order.lines.length);
    }
    const mixed = plan.filter((order) => new Set(order.lines.map((line) => skuByCode(line.sku).category)).size > 1);
    expect(mixed.length).toBeGreaterThan(60);
    expect(count(plan, (order) => order.target)).toMatchObject({ DISPATCHED: 140, RESERVED: 32, OPEN: 28, HELD: 8 });
    expect(targetOf(1)).toBe('DISPATCHED');
    expect(targetOf(260)).toBe('RELEASED_UNASSIGNED');
  });

  it('never plans more demand than stored stock, except the orders meant to be held', () => {
    const stored = storedStock();
    const demand = new Map<string, number>();
    for (const order of plan.filter((item) => item.target !== 'HELD')) {
      for (const line of order.lines) demand.set(line.sku, (demand.get(line.sku) ?? 0) + line.quantity);
    }
    for (const [sku, units] of demand) expect(units, sku).toBeLessThanOrEqual(stored.get(sku)! * 0.7);
    for (const order of plan.filter((item) => item.target === 'HELD')) {
      expect(order.lines.some((line) => line.quantity > (stored.get(line.sku) ?? 0)), order.code).toBe(true);
    }
  });
});

describe('rich demo history and keys', () => {
  it('builds 13 weekly buckets per SKU within the upload limit, with visible seasonality', () => {
    const history = demandHistory('2026-12-16');
    expect(history.coverageStart).toBe('2026-09-16');
    expect(history.coverageEnd).toBe('2026-12-15');
    expect(history.rows.length).toBeLessThanOrEqual(1000);
    expect(new Set(history.rows.map((row) => row.date)).size).toBe(13);
    syntheticHistorySchema.parse({ ...history, rows: history.rows.map((row) => ({ ...row, skuId: '00000000-0000-4000-8000-000000000000', sku: undefined })).map(({ sku: _sku, ...row }) => row) });
    const units = (sku: string, date: string) => history.rows.find((row) => row.sku === sku && row.date === date)?.units ?? 0;
    // Last week carries the electronics sale; the week before does not.
    expect(units('ELE-CABLE-USBC', '2026-12-15')).toBeGreaterThan(2 * units('ELE-CABLE-USBC', '2026-12-08'));
    expect(demandHistory('2026-12-16')).toEqual(history);
  });

  it('derives stable, distinct RFC 4122 idempotency keys and refuses hosted targets', () => {
    const key = deterministicKey('rich-demo-v1', 'fc.manager1', 'order:SO-00001:create');
    expect(key).toBe(deterministicKey('rich-demo-v1', 'fc.manager1', 'order:SO-00001:create'));
    expect(key).not.toBe(deterministicKey('rich-demo-v1', 'fc.manager1', 'order:SO-00002:create'));
    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(demoBaseUrl({ DEMO_URL: 'http://localhost:33851/' })).toBe('http://localhost:33851');
    expect(() => demoBaseUrl({ DEMO_URL: 'https://wms.example.com' })).toThrow(/loopback/);
  });
});


describe('explicit non-resetting population target', () => {
  it('requires exact origin confirmation and verified remote TLS', () => {
    const env = { POPULATE_URL: 'https://wms.example.com', POPULATE_DATABASE_URL: 'postgres://wms_runtime:synthetic-test-only@db.example.com/postgres', POPULATE_CONFIRM: 'FC01@https://wms.example.com', DATABASE_SSL: 'verify-full' };
    expect(populationTarget(env, true)).toMatchObject({ base: env.POPULATE_URL, database: 'postgres', host: 'db.example.com' });
    expect(() => populationTarget({ ...env, POPULATE_CONFIRM: 'FC01@https://wrong.example.com' }, true)).toThrow(/POPULATE_CONFIRM/);
    expect(() => populationTarget({ ...env, DATABASE_SSL: 'disable' }, true)).toThrow(/verify-full/);
    expect(() => populationTarget({ ...env, POPULATE_URL: 'http://wms.example.com' }, true)).toThrow(/HTTPS/);
    expect(() => populationTarget({ ...env, POPULATE_URL: 'https://wms.example.com/path' }, true)).toThrow(/origin/);
    expect(() => populationTarget({ ...env, POPULATE_URL: 'https://user:secret@wms.example.com' }, true)).toThrow(/origin/);
    expect(() => populationTarget(env)).toThrow(); // flags cannot silently relax local guards
  });
});
