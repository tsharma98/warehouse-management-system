import { EMPTY_SPATIAL, type Location, type LocationLoad, type Task, type WarehouseException, type Zone } from '@wms/contracts';
import { describe, expect, it } from 'vitest';
import { buildPlan } from './layout';
import { loadStep, loadText, percentText, utilization, zoneTotals } from './load';
import { exceptionsByPlace, tasksByPlace } from './marks';

const zone = (code: string): Zone => ({ id: `zone-${code}`, code, name: code, locationCount: 0, version: 1 });
const place = (zoneCode: string, code: string, over: Partial<Location> = {}, load: Partial<LocationLoad> = {}): Location => ({
  id: `id-${code}`,
  zoneId: `zone-${zoneCode}`,
  zoneCode,
  code,
  type: 'STORAGE',
  active: true,
  blocked: false,
  capabilities: [],
  unitCapacity: 100,
  maxWeightG: null,
  spatial: EMPTY_SPATIAL,
  version: 1,
  ...over,
  load: { physicalUnits: 0, unidentifiedUnits: 0, pendingIncomingUnits: 0, effectiveUnits: 0, physicalWeightG: 0, pendingIncomingWeightG: 0, effectiveWeightG: 0, skuCount: 0, ...load },
});
const at = (aisle: string | null, rack: string | null = null, level: string | null = null) => ({ spatial: { ...EMPTY_SPATIAL, aisle, rack, level } });

describe('floor plan layout', () => {
  it('puts a zone where most of its locations belong, and an even split at the earlier step', () => {
    const { areas } = buildPlan(
      [zone('MAIN'), zone('DOCK'), zone('EVEN')],
      [place('MAIN', 'S-1'), place('MAIN', 'S-2'), place('MAIN', 'P-1', { type: 'PACKING' }), place('DOCK', 'R-1', { type: 'RECEIVING' }), place('DOCK', 'Q-1', { type: 'QUARANTINE' }), place('EVEN', 'P-2', { type: 'PACKING' }), place('EVEN', 'S-3')],
    );
    expect(areas.map((area) => [area.id, area.zones.map((entry) => entry.zone.code)])).toEqual([
      ['in', ['DOCK']],
      ['storage', ['EVEN', 'MAIN']],
      ['out', []],
    ]);
  });

  it('sorts by aisle, rack and level in natural order, with unrecorded aisles last and never guessed', () => {
    const locations = [place('A', 'A-9'), place('A', 'A-1', at('A', '10')), place('A', 'A-2', at('A', '2', '2')), place('A', 'A-3', at('A', '2', '1')), place('A', 'A-4', at('A 10', '1')), place('A', 'A-5', at('A 2', '1'))];
    const aisles = buildPlan([zone('A')], locations).areas[1]!.zones[0]!.aisles;
    expect(aisles.map((aisle) => [aisle.name, aisle.locations.map((location) => location.code)])).toEqual([
      ['A', ['A-3', 'A-2', 'A-1']],
      ['A 2', ['A-5']],
      ['A 10', ['A-4']],
      [null, ['A-9']],
    ]);
    expect(buildPlan([zone('A')], [...locations].reverse()).areas[1]!.zones[0]!.aisles).toEqual(aisles);
  });

  it('names zones without a location instead of dropping them', () => {
    expect(buildPlan([zone('A'), zone('B')], [place('A', 'A-1')]).empty.map((entry) => entry.code)).toEqual(['B']);
  });
});

describe('load of a location', () => {
  it('is decided by the tighter limit', () => {
    const rack = place('A', 'A-1', { maxWeightG: 100_000 }, { effectiveUnits: 20, effectiveWeightG: 100_000 });
    expect(utilization(rack)).toEqual({ percent: 100, by: 'weight', weightUnknown: false });
    expect([loadStep(rack), loadText(rack)]).toEqual(['near', '100% of weight']);
  });

  it('never shows an unknown load or a missing limit as zero', () => {
    const noLimit = place('A', 'A-1', { unitCapacity: null }, { effectiveUnits: 35, effectiveWeightG: 35_000 });
    expect([utilization(noLimit), loadStep(noLimit), loadText(noLimit)]).toEqual([null, 'unknown', '35 units, no limit']);
    const onlyWeight = place('A', 'A-2', { unitCapacity: null, maxWeightG: 1000 }, { effectiveUnits: 1, effectiveWeightG: null });
    expect([utilization(onlyWeight), loadStep(onlyWeight), loadText(onlyWeight)]).toEqual([null, 'unknown', '1 unit, weight unknown']);
    const both = place('A', 'A-3', { maxWeightG: 1000 }, { effectiveUnits: 10, effectiveWeightG: null });
    expect(utilization(both)).toEqual({ percent: 10, by: 'units', weightUnknown: true });
  });

  it('uses the thresholds of the planning advice', () => {
    const step = (effectiveUnits: number) => loadStep(place('A', 'A-1', {}, { effectiveUnits }));
    expect([0, 1, 24, 25, 49, 50, 84, 85, 100, 101].map(step)).toEqual(['empty', 'low', 'low', 'medium', 'medium', 'high', 'high', 'near', 'near', 'over']);
  });

  it('rounds so that the text never contradicts a limit', () => {
    expect([0, 0.4, 84.9, 99.99, 100, 100.01, 120].map(percentText)).toEqual(['0%', 'below 1%', '84%', '99%', '100%', '101%', '120%']);
  });

  it('adds up a zone only over places with a limit, and counts the others', () => {
    expect(zoneTotals([place('A', 'A-1', {}, { effectiveUnits: 40 }), place('A', 'A-2', { unitCapacity: null, blocked: true }, { effectiveUnits: 7 })])).toEqual({ used: 40, limit: 100, withoutLimit: 1, blocked: 1 });
  });
});

describe('marks', () => {
  const task = (id: string, source?: string, destination?: string) =>
    ({ id, source: source ? { locationId: source } : null, destination: destination ? { locationId: destination } : null }) as unknown as Task;
  const exception = (id: string, over: object) => ({ id, task: null, location: null, balance: null, ...over }) as unknown as WarehouseException;

  it('counts a task at both of its places, and keeps tasks without a place', () => {
    const { at, elsewhere } = tasksByPlace([task('pick', 'a', 'b'), task('same', 'a', 'a'), task('pack')]);
    expect([at.get('a')?.length, at.get('b')?.length, elsewhere.map((item) => item.id)]).toEqual([2, 1, ['pack']]);
  });

  it('finds the place of an exception from itself, its goods or its task', () => {
    const { at, elsewhere } = exceptionsByPlace(
      [exception('own', { location: { id: 'a' } }), exception('goods', { balance: { locationCode: 'B-1' } }), exception('task', { task: { id: 'pick' } }), exception('none', {})],
      [{ id: 'b', code: 'B-1' }],
      [task('pick', 'a', 'c')],
    );
    expect(Object.fromEntries([...at].map(([place, items]) => [place, items.map((item) => item.id)]))).toEqual({ a: ['own', 'task'], b: ['goods'], c: ['task'] });
    expect(elsewhere.map((item) => item.id)).toEqual(['none']);
  });
});
