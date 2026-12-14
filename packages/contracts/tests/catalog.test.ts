import { describe, expect, it } from 'vitest';
import {
  EMPTY_SPATIAL,
  balanceListQuerySchema,
  capabilitySetSchema,
  createLocationSchema,
  createSkuSchema,
  locationCodeSchema,
  metresSchema,
  moneySchema,
  pageQuerySchema,
  spatialSchema,
  updateSkuSchema,
} from '../src/index.js';

const ZONE_ID = '00000000-0000-4000-8000-000000000001';

describe('master-data codes', () => {
  it('trims and upper-cases codes so scans and typed codes compare equal', () => {
    expect(locationCodeSchema.parse('  a-01.b ')).toBe('A-01.B');
  });

  it.each(['', ' ', '-A', 'A B', 'A/B', 'X'.repeat(65)])('rejects location code %j', (value) => {
    expect(locationCodeSchema.safeParse(value).success).toBe(false);
  });

  it('returns capability sets upper-case, sorted and without duplicates', () => {
    expect(capabilitySetSchema.parse(['frozen', 'CHILLED', 'chilled'])).toEqual(['CHILLED', 'FROZEN']);
    expect(capabilitySetSchema.safeParse(['1HOT']).success).toBe(false);
  });
});

describe('exact numbers', () => {
  it.each(['0', '12.5', '12.1250', '99999999999999.9999'])('accepts money %s', (value) => {
    expect(moneySchema.parse(value)).toBe(value);
  });

  it.each(['-1', '1.23456', '1e3', '0x10', '', '1.'])('rejects money %j', (value) => {
    expect(moneySchema.safeParse(value).success).toBe(false);
  });

  it('accepts signed coordinates but only positive dimensions', () => {
    expect(metresSchema.parse('-12.345')).toBe('-12.345');
    expect(spatialSchema.safeParse({ ...EMPTY_SPATIAL, x: '-1.5', width: '1.2' }).success).toBe(true);
    expect(spatialSchema.safeParse({ ...EMPTY_SPATIAL, width: '0' }).success).toBe(false);
    expect(spatialSchema.safeParse({ ...EMPTY_SPATIAL, x: '1.2345' }).success).toBe(false);
    expect(spatialSchema.safeParse({ ...EMPTY_SPATIAL, colour: 'red' }).success).toBe(false);
  });
});

describe('location and SKU commands', () => {
  const location = {
    zoneId: ZONE_ID,
    code: 's-01',
    type: 'STORAGE',
    blocked: false,
    capabilities: [],
    unitCapacity: 100,
    maxWeightG: 250_000,
    spatial: EMPTY_SPATIAL,
  };

  it('accepts a complete location and normalizes its code', () => {
    expect(createLocationSchema.parse(location)).toMatchObject({ code: 'S-01', unitCapacity: 100 });
  });

  it.each([
    ['zero capacity', { unitCapacity: 0 }],
    ['fractional capacity', { unitCapacity: 1.5 }],
    ['zero weight limit', { maxWeightG: 0 }],
    ['unknown type', { type: 'ROOF' }],
    ['unknown field', { quantity: 5 }],
  ])('rejects a location with %s', (_label, change) => {
    expect(createLocationSchema.safeParse({ ...location, ...change }).success).toBe(false);
  });

  const sku = {
    code: 'milk-1l',
    name: ' Milk 1 L ',
    batchTracked: true,
    expiryTracked: true,
    requiredCapabilities: ['chilled'],
    unitWeightG: 0,
    unitCost: '42.5',
    identifiers: ['8901', ' 8901 ', 'abc/1'],
  };

  it('accepts a SKU with zero unit weight and deduplicated identifiers', () => {
    expect(createSkuSchema.parse(sku)).toMatchObject({
      code: 'MILK-1L',
      name: 'Milk 1 L',
      requiredCapabilities: ['CHILLED'],
      unitWeightG: 0,
      identifiers: ['8901', 'ABC/1'],
    });
  });

  it('requires the edited version and the full configuration on update', () => {
    const config = Object.fromEntries(Object.entries(sku).filter(([key]) => key !== 'code'));
    expect(updateSkuSchema.safeParse({ ...config, active: true }).success).toBe(false);
    expect(updateSkuSchema.safeParse({ ...config, active: true, expectedVersion: 1 }).success).toBe(true);
    expect(updateSkuSchema.safeParse({ ...config, code: 'X', active: true, expectedVersion: 1 }).success).toBe(false);
  });
});

describe('list queries', () => {
  it('defaults and bounds paging', () => {
    expect(pageQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
    expect(pageQuerySchema.safeParse({ limit: '201' }).success).toBe(false);
    expect(balanceListQuerySchema.parse({ includeEmpty: 'true', condition: 'ACCEPTED' })).toMatchObject({
      includeEmpty: true,
      condition: 'ACCEPTED',
    });
    expect(balanceListQuerySchema.safeParse({ includeEmpty: 'yes' }).success).toBe(false);
  });
});
