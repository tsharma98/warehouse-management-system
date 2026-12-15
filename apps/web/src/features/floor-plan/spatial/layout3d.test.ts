import { EMPTY_SPATIAL, type Location, type LocationType, type Zone } from '@wms/contracts';
import { describe, expect, it } from 'vitest';
import { BASE, buildSpatialLayout, DIM, type SpatialLayout } from './layout3d';

const zone = (code: string): Zone => ({ id: `zone-${code}`, code, name: `Zone ${code}`, locationCount: 0, version: 1 });
const place = (zoneCode: string, code: string, type: LocationType = 'STORAGE', aisle: string | null = null, rack: string | null = null, level: string | null = null): Location => ({
  id: `id-${code}`,
  zoneId: `zone-${zoneCode}`,
  zoneCode,
  code,
  type,
  active: true,
  blocked: false,
  capabilities: [],
  unitCapacity: 100,
  maxWeightG: null,
  spatial: { ...EMPTY_SPATIAL, aisle, rack, level },
  version: 1,
  load: { physicalUnits: 0, unidentifiedUnits: 0, pendingIncomingUnits: 0, effectiveUnits: 0, physicalWeightG: 0, pendingIncomingWeightG: 0, effectiveWeightG: 0, skuCount: 0 },
});

/** A deterministic pseudo-random order, so that a shuffle is the same on every run. */
function shuffled<T>(items: T[], seed: number): T[] {
  const copy = [...items];
  let state = seed;
  for (let index = copy.length - 1; index > 0; index -= 1) {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
    const other = state % (index + 1);
    [copy[index], copy[other]] = [copy[other]!, copy[index]!];
  }
  return copy;
}

/** A large configured warehouse: `zones` storage zones of 4 aisles × racks × 4 levels, plus docks. */
function warehouse(zones: number, racksPerAisle: number): { zones: Zone[]; locations: Location[] } {
  const all = [zone('DOCK'), zone('SHIP'), ...Array.from({ length: zones }, (_, index) => zone(`S${String(index + 1).padStart(2, '0')}`))];
  const locations: Location[] = [];
  for (let dock = 1; dock <= 6; dock += 1) locations.push(place('DOCK', `RCV-${dock}`, 'RECEIVING'));
  locations.push(place('DOCK', 'QC-1', 'QC'), place('DOCK', 'QUAR-1', 'QUARANTINE'));
  for (let pack = 1; pack <= 5; pack += 1) locations.push(place('SHIP', `PACK-${pack}`, 'PACKING'), place('SHIP', `STG-${pack}`, 'STAGING'));
  for (const storage of all.slice(2))
    for (const aisle of ['A', 'B', 'C', 'D'])
      for (let rack = 1; rack <= racksPerAisle; rack += 1)
        for (let level = 1; level <= 4; level += 1) locations.push(place(storage.code, `${storage.code}-${aisle}${rack}-${level}`, 'STORAGE', aisle, String(rack), String(level)));
  return { zones: all, locations };
}

function overlaps(layout: SpatialLayout): string[] {
  const found: string[] = [];
  const slots = [...layout.slots].sort((a, b) => a.x - a.w / 2 - (b.x - b.w / 2));
  for (let i = 0; i < slots.length; i += 1) {
    const a = slots[i]!;
    for (let j = i + 1; j < slots.length; j += 1) {
      const b = slots[j]!;
      if (b.x - b.w / 2 >= a.x + a.w / 2) break;
      const apart = Math.abs(a.z - b.z) * 2 >= a.d + b.d || a.y + a.h <= b.y || b.y + b.h <= a.y;
      if (!apart) found.push(`${a.location.code}/${b.location.code}`);
    }
  }
  return found;
}

describe('3D layout', () => {
  it('draws every given location exactly once, in keyboard order', () => {
    const { zones, locations } = warehouse(3, 5);
    const layout = buildSpatialLayout(zones, locations);
    expect(layout.slots).toHaveLength(locations.length);
    expect(new Set(layout.slots.map((slot) => slot.location.id)).size).toBe(locations.length);
    expect(layout.slots.map((slot) => slot.index)).toEqual(locations.map((_, index) => index));
  });

  it('gives the same scene for the same configuration in any order', () => {
    const { zones, locations } = warehouse(4, 6);
    const first = buildSpatialLayout(zones, locations);
    const again = buildSpatialLayout(shuffled(zones, 7), shuffled(locations, 11));
    const summary = (layout: SpatialLayout) => layout.slots.map((slot) => [slot.location.code, slot.x.toFixed(3), slot.y.toFixed(3), slot.z.toFixed(3)].join(' '));
    expect(summary(again)).toEqual(summary(first));
    expect(again.zones.map((block) => [block.zone.code, block.x, block.z])).toEqual(first.zones.map((block) => [block.zone.code, block.x, block.z]));
  });

  it('flows from In through Storage to Out, left to right', () => {
    const { zones, locations } = warehouse(2, 3);
    const layout = buildSpatialLayout(zones, locations);
    expect(layout.bands.map((band) => band.label)).toEqual(['In', 'Storage', 'Out']);
    const x = (code: string) => layout.zones.find((block) => block.zone.code === code)!.x;
    expect(x('DOCK')).toBeLessThan(x('S01'));
    expect(x('S01')).toBeLessThan(x('SHIP'));
  });

  it('stacks the levels of a rack and puts its bays side by side', () => {
    const layout = buildSpatialLayout([zone('A')], [place('A', 'A-1-2', 'STORAGE', 'A', '1', '2'), place('A', 'A-1-1', 'STORAGE', 'A', '1', '1'), place('A', 'A-2-1', 'STORAGE', 'A', '2', '1')]);
    const slot = (code: string) => layout.slots.find((candidate) => candidate.location.code === code)!;
    expect(slot('A-1-2').x).toBe(slot('A-1-1').x);
    expect(slot('A-1-2').y).toBeCloseTo(slot('A-1-1').y + DIM.level);
    expect(slot('A-2-1').x).toBeCloseTo(slot('A-1-1').x + DIM.bay);
    expect(layout.racks.map((rack) => rack.levels)).toEqual([2, 1]);
    expect(layout.walkways).toEqual([expect.objectContaining({ label: 'A', continued: false })]);
  });

  it('falls back to one ground-level bay per place when aisle, rack or level is not recorded', () => {
    const layout = buildSpatialLayout([zone('X')], [place('X', 'X2'), place('X', 'X1'), place('X', 'X3', 'STORAGE', null, '7')]);
    expect(layout.slots.map((slot) => slot.location.code)).toEqual(['X3', 'X1', 'X2']);
    expect(new Set(layout.slots.map((slot) => slot.y))).toEqual(new Set([BASE + 0.1]));
    expect(layout.walkways.map((walkway) => walkway.label)).toEqual([null]);
    expect(overlaps(layout)).toEqual([]);
  });

  it('puts two places recorded at the same rack and level side by side, never on top of each other', () => {
    const layout = buildSpatialLayout([zone('D')], [place('D', 'D-1', 'STORAGE', 'A', '1', '1'), place('D', 'D-2', 'STORAGE', 'A', '1', '1')]);
    expect(overlaps(layout)).toEqual([]);
    expect(layout.racks).toEqual([expect.objectContaining({ w: 2 * DIM.bay, levels: 1 })]);
  });

  it('draws places that are not storage as floor areas', () => {
    const layout = buildSpatialLayout([zone('IN')], [place('IN', 'RCV', 'RECEIVING'), place('IN', 'QC', 'QC'), place('IN', 'S1', 'STORAGE')]);
    expect(layout.slots.filter((slot) => slot.kind === 'floor').map((slot) => slot.location.code)).toEqual(['QC', 'RCV']);
    expect(layout.pads).toHaveLength(2);
    expect(layout.slots.find((slot) => slot.location.code === 'S1')!.kind).toBe('rack');
  });

  it('keeps zones without a location as empty blocks', () => {
    const layout = buildSpatialLayout([zone('FULL'), zone('NONE')], [place('FULL', 'F1')]);
    expect(layout.zones.map((block) => [block.zone.code, block.empty])).toEqual([
      ['FULL', false],
      ['NONE', true],
    ]);
  });

  it('draws nothing, without failing, for a warehouse without zones', () => {
    const layout = buildSpatialLayout([], []);
    expect(layout).toMatchObject({ slots: [], zones: [], bands: [] });
  });

  it('leaves out locations of zones that are not shown, as the 2D plan does', () => {
    const layout = buildSpatialLayout([zone('A')], [place('A', 'A1'), place('B', 'B1')]);
    expect(layout.slots.map((slot) => slot.location.code)).toEqual(['A1']);
  });

  it('continues a long aisle on new runs, and never splits a rack', () => {
    const locations = Array.from({ length: 205 }, (_, index) => place('L', `L${String(index).padStart(3, '0')}`, 'STORAGE', 'B'));
    const layout = buildSpatialLayout([zone('L')], locations);
    expect(layout.walkways).toHaveLength(Math.ceil(205 / DIM.maxRun));
    expect(layout.walkways.filter((walkway) => walkway.continued)).toHaveLength(Math.ceil(205 / DIM.maxRun) - 1);
    expect(Math.max(...layout.walkways.map((walkway) => walkway.w))).toBeLessThanOrEqual(DIM.maxRun * DIM.bay + 1e-9);
    expect(overlaps(layout)).toEqual([]);
  });

  it('lays out a large warehouse of 2,000 locations without overlaps, quickly', () => {
    const { zones, locations } = warehouse(25, 5);
    expect(locations.length).toBeGreaterThanOrEqual(2_000);
    const started = performance.now();
    const layout = buildSpatialLayout(zones, locations);
    const took = performance.now() - started;
    expect(layout.slots).toHaveLength(locations.length);
    expect(overlaps(layout)).toEqual([]);
    // Zones do not overlap either.
    for (const a of layout.zones)
      for (const b of layout.zones) if (a !== b) expect(Math.abs(a.x - b.x) * 2 >= a.w + b.w - 1e-9 || Math.abs(a.z - b.z) * 2 >= a.d + b.d - 1e-9).toBe(true);
    // Roughly square, so that it fits a screen.
    const { minX, maxX, minZ, maxZ } = layout.bounds;
    expect((maxX - minX) / (maxZ - minZ)).toBeLessThan(4);
    expect(took).toBeLessThan(500);
  });
});
