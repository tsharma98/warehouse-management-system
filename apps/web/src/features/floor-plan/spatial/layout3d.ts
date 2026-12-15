import type { Location, Zone } from '@wms/contracts';
import { AREAS, buildPlan } from '../layout';

/**
 * The 3D schematic's geometry, from the configured zones and locations only. A pure function: the
 * same configuration always gives the same scene, whatever order the API lists it in. It is a
 * logical arrangement (flow from In to Storage to Out, then zone, aisle, rack and level), not a
 * measured floor plan: recorded coordinates and sizes are not used.
 *
 * Units are schematic metres. y is up. Every given location becomes exactly one slot.
 */
export const DIM = {
  /** Width of one bay of a rack, and the depth of a rack. */
  bay: 1.3,
  depth: 1.1,
  /** Height of one rack level. */
  level: 1.05,
  /** Walkway in front of a rack run. */
  walk: 1.6,
  /** Floor pad of one place that is not storage (receiving, inspection, packing...). */
  pad: 2.2,
  zonePadding: 0.9,
  zoneGap: 1.6,
  bandGap: 3.4,
  /** A rack run longer than this many bays continues on a new run. */
  maxRun: 20,
  /** Pads per row of an operational area. */
  maxPads: 6,
  /** Size of a zone without locations. */
  emptyZone: [5, 3.4] as const,
} as const;

/** Height of a zone's base: everything in a zone stands on it. */
export const BASE = 0.12;

export interface Box {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface Slot extends Box {
  location: Location;
  /** Position in keyboard order: In to Out, zone, run, bay, level. */
  index: number;
  /** A rack bay (storage) or a floor area (every other location type). */
  kind: 'rack' | 'floor';
  /** Floor of the slot (y), and the height it may fill. */
  y: number;
  h: number;
  zoneId: string;
}

/** One rack: its bays side by side, its levels stacked. Drawn as the frame around its slots. */
export interface RackFrame extends Box {
  levels: number;
}

export interface Walkway extends Box {
  /** Null: no aisle recorded. Never guessed. */
  label: string | null;
  continued: boolean;
}

export interface ZoneBlock extends Box {
  zone: Zone;
  area: string;
  /** No location to draw (none configured, or all filtered out). */
  empty: boolean;
}

export interface Band {
  id: string;
  label: string;
  x: number;
  w: number;
}

export interface SpatialLayout {
  slots: Slot[];
  racks: RackFrame[];
  walkways: Walkway[];
  pads: Box[];
  zones: ZoneBlock[];
  bands: Band[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number; maxY: number };
}

const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const byText = (a: string | null, b: string | null): number => (a === b ? 0 : a === null ? 1 : b === null ? -1 : natural.compare(a, b));

interface Column {
  /** Levels in order, each with the places recorded at that level. */
  levels: Location[][];
  width: number;
}

/** A rack's places by level. Places without a rack are a column each; without a level, level one. */
function columnsOf(locations: Location[]): Column[] {
  const racks = new Map<string, Location[]>();
  for (const location of locations) {
    const key = location.spatial.rack === null ? `#${location.code}` : `R${location.spatial.rack}`;
    racks.set(key, [...(racks.get(key) ?? []), location]);
  }
  return [...racks.values()].map((places) => {
    const levels = [...new Set(places.map((place) => place.spatial.level))].sort(byText).map((level) => places.filter((place) => place.spatial.level === level).sort((a, b) => natural.compare(a.code, b.code)));
    return { levels, width: Math.max(...levels.map((level) => level.length)) * DIM.bay };
  });
}

/** Splits a long aisle into runs of at most `maxRun` bays; a rack is never split. */
function runsOf(columns: Column[]): Column[][] {
  const runs: Column[][] = [];
  let run: Column[] = [];
  let width = 0;
  for (const column of columns) {
    if (run.length > 0 && width + column.width > DIM.maxRun * DIM.bay) {
      runs.push(run);
      run = [];
      width = 0;
    }
    run.push(column);
    width += column.width;
  }
  if (run.length > 0) runs.push(run);
  return runs;
}

interface Content {
  slots: Omit<Slot, 'index' | 'zoneId'>[];
  racks: RackFrame[];
  walkways: Walkway[];
  pads: Box[];
  w: number;
  d: number;
}

const shift = <T extends Box>(box: T, dx: number, dz: number): T => ({ ...box, x: box.x + dx, z: box.z + dz });

/** One zone in local coordinates, from (0, 0): rack runs with their walkways, then floor areas. */
function zoneContent(aisles: { name: string | null; locations: Location[] }[]): Content {
  const content: Content = { slots: [], racks: [], walkways: [], pads: [], w: 0, d: 0 };
  let z = 0;
  for (const aisle of aisles) {
    const storage = aisle.locations.filter((location) => location.type === 'STORAGE');
    runsOf(columnsOf(storage)).forEach((run, runIndex) => {
      let x = 0;
      for (const column of run) {
        content.racks.push({ x: x + column.width / 2, z: z + DIM.depth / 2, w: column.width, d: DIM.depth, levels: column.levels.length });
        column.levels.forEach((places, level) =>
          places.forEach((location, side) =>
            content.slots.push({ location, kind: 'rack', x: x + (side + 0.5) * DIM.bay, z: z + DIM.depth / 2, w: DIM.bay - 0.24, d: DIM.depth - 0.22, y: BASE + level * DIM.level + 0.1, h: DIM.level - 0.32 }),
          ),
        );
        x += column.width;
      }
      content.walkways.push({ x: x / 2, z: z + DIM.depth + DIM.walk / 2, w: x, d: DIM.walk, label: aisle.name, continued: runIndex > 0 });
      content.w = Math.max(content.w, x);
      z += DIM.depth + DIM.walk;
    });
  }
  const floor = aisles.flatMap((aisle) => aisle.locations.filter((location) => location.type !== 'STORAGE'));
  const perRow = Math.min(DIM.maxPads, Math.max(1, Math.ceil(Math.sqrt(floor.length))));
  floor.forEach((location, index) => {
    const x = (index % perRow) * DIM.pad + DIM.pad / 2;
    const pz = z + Math.floor(index / perRow) * DIM.pad + DIM.pad / 2;
    content.pads.push({ x, z: pz, w: DIM.pad - 0.25, d: DIM.pad - 0.25 });
    content.slots.push({ location, kind: 'floor', x, z: pz, w: DIM.pad - 0.75, d: DIM.pad - 0.75, y: BASE + 0.04, h: 0.75 });
  });
  if (floor.length > 0) {
    content.w = Math.max(content.w, perRow * DIM.pad);
    z += Math.ceil(floor.length / perRow) * DIM.pad;
  }
  content.d = z;
  return content;
}

/** Places blocks in rows no wider than `width`, in order. Returns their offsets and the size used. */
function shelf(blocks: { w: number; d: number }[], width: number): { offsets: { x: number; z: number }[]; w: number; d: number } {
  const offsets: { x: number; z: number }[] = [];
  let x = 0;
  let z = 0;
  let row = 0;
  let used = 0;
  for (const block of blocks) {
    if (x > 0 && x + block.w > width) {
      z += row + DIM.zoneGap;
      x = 0;
      row = 0;
    }
    offsets.push({ x, z });
    x += block.w + DIM.zoneGap;
    used = Math.max(used, x - DIM.zoneGap);
    row = Math.max(row, block.d);
  }
  return { offsets, w: used, d: blocks.length ? z + row : 0 };
}

/**
 * The scene of the given zones and locations. Locations of zones that are not given are left out,
 * as on the 2D plan. `zones` without a location to show become empty blocks, so nothing disappears.
 */
export function buildSpatialLayout(zones: Zone[], locations: Location[]): SpatialLayout {
  const plan = buildPlan(zones, locations);
  const layout: SpatialLayout = { slots: [], racks: [], walkways: [], pads: [], zones: [], bands: [], bounds: { minX: 0, maxX: 0, minZ: 0, maxZ: 0, maxY: 0 } };
  let bandX = 0;
  for (const area of AREAS) {
    const entries = plan.areas.find((candidate) => candidate.id === area.id)!.zones.map((entry) => ({ entry, content: zoneContent(entry.aisles) }));
    const empty = area.id === 'storage' ? plan.empty : [];
    if (entries.length === 0 && empty.length === 0) continue;
    const blocks = [
      ...entries.map(({ content }) => ({ w: content.w + 2 * DIM.zonePadding, d: content.d + 2 * DIM.zonePadding })),
      ...empty.map(() => ({ w: DIM.emptyZone[0], d: DIM.emptyZone[1] })),
    ];
    // In and Out are a column along the wall; storage fills a roughly square block.
    const surface = blocks.reduce((sum, block) => sum + (block.w + DIM.zoneGap) * (block.d + DIM.zoneGap), 0);
    const widest = Math.max(...blocks.map((block) => block.w));
    const placed = shelf(blocks, area.id === 'storage' ? Math.max(widest, Math.sqrt(surface) * 1.35) : widest);
    entries.forEach(({ entry, content }, index) => {
      const at = placed.offsets[index]!;
      const ox = bandX + at.x + DIM.zonePadding;
      const oz = at.z + DIM.zonePadding;
      const block = blocks[index]!;
      layout.zones.push({ zone: entry.zone, area: area.label, empty: false, x: bandX + at.x + block.w / 2, z: at.z + block.d / 2, w: block.w, d: block.d });
      for (const slot of content.slots) layout.slots.push({ ...shift(slot, ox, oz), index: layout.slots.length, zoneId: entry.zone.id });
      layout.racks.push(...content.racks.map((rack) => shift(rack, ox, oz)));
      layout.walkways.push(...content.walkways.map((walkway) => shift(walkway, ox, oz)));
      layout.pads.push(...content.pads.map((pad) => shift(pad, ox, oz)));
    });
    empty.forEach((zone, index) => {
      const at = placed.offsets[entries.length + index]!;
      layout.zones.push({ zone, area: area.label, empty: true, x: bandX + at.x + DIM.emptyZone[0] / 2, z: at.z + DIM.emptyZone[1] / 2, w: DIM.emptyZone[0], d: DIM.emptyZone[1] });
    });
    layout.bands.push({ id: area.id, label: area.label, x: bandX + placed.w / 2, w: placed.w });
    bandX += placed.w + DIM.bandGap;
  }
  return centred(layout);
}

/** Moves the scene so that its floor is centred on the origin. */
function centred(layout: SpatialLayout): SpatialLayout {
  if (layout.zones.length === 0) return layout;
  const minX = Math.min(...layout.zones.map((zone) => zone.x - zone.w / 2));
  const maxX = Math.max(...layout.zones.map((zone) => zone.x + zone.w / 2));
  const minZ = Math.min(...layout.zones.map((zone) => zone.z - zone.d / 2));
  const maxZ = Math.max(...layout.zones.map((zone) => zone.z + zone.d / 2));
  const dx = -(minX + maxX) / 2;
  const dz = -(minZ + maxZ) / 2;
  return {
    slots: layout.slots.map((slot) => shift(slot, dx, dz)),
    racks: layout.racks.map((rack) => shift(rack, dx, dz)),
    walkways: layout.walkways.map((walkway) => shift(walkway, dx, dz)),
    pads: layout.pads.map((pad) => shift(pad, dx, dz)),
    zones: layout.zones.map((zone) => shift(zone, dx, dz)),
    bands: layout.bands.map((band) => ({ ...band, x: band.x + dx })),
    bounds: { minX: minX + dx, maxX: maxX + dx, minZ: minZ + dz, maxZ: maxZ + dz, maxY: BASE + Math.max(1, ...layout.racks.map((rack) => rack.levels * DIM.level)) },
  };
}
