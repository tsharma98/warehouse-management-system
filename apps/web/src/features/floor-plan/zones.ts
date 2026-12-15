import type { Location, LocationType, Task, WarehouseException } from '@wms/contracts';
import type { PlanArea } from './layout';
import { AREAS } from './layout';
import { loadStep, loadText, utilization, type LoadStep } from './load';

/** What a tile shows of a place: blocked hides the load colour, as on the floor plan. */
export type PlaceState = LoadStep | 'blocked';

/** One location of a zone card: its own utilization, never a share of the zone. */
export interface PlaceRow {
  id: string;
  code: string;
  state: PlaceState;
  step: LoadStep;
  /** Share of the tighter known limit, counting goods on the way; null when no limit has a known load. */
  percent: number | null;
  text: string;
  weightUnknown: boolean;
  onTheWay: number;
  unidentified: number;
}

export interface ZoneOverview {
  id: string;
  code: string;
  name: string;
  area: string;
  /** Every active location of the zone, in the order of the floor plan. */
  places: PlaceState[];
  counts: Partial<Record<PlaceState, number>>;
  /** Identified units that are there now. Goods on the way and unidentified goods are apart. */
  stored: number;
  onTheWay: number;
  unidentified: number;
  tasks: number;
  exceptions: number;
  fullest: { code: string; text: string } | null;
  /** Every active location, the most pressing first (`byPressure`). */
  rows: PlaceRow[];
  /** Location types present, in the order of the flow. */
  types: LocationType[];
  /** Capabilities that every location of the zone has. */
  capabilities: string[];
}

/** Above a limit, then from 85%, then blocked, then fullest; unknown and empty last. */
const PRESSURE: Record<LoadStep, number> = { over: 0, near: 1, high: 3, medium: 3, low: 3, unknown: 4, empty: 5 };
const pressure = (row: PlaceRow) => (row.state === 'blocked' && row.step !== 'over' && row.step !== 'near' ? 2 : PRESSURE[row.step]);
export function byPressure(a: PlaceRow, b: PlaceRow): number {
  return pressure(a) - pressure(b) || (b.percent ?? -1) - (a.percent ?? -1) || a.code.localeCompare(b.code);
}

const FLOW: readonly LocationType[] = AREAS.flatMap((area) => [...area.types]);

/** One entry per zone with a location. A task between two places of a zone counts once. */
export function zoneOverviews(areas: PlanArea[], tasksAt: Map<string, Task[]>, exceptionsAt: Map<string, WarehouseException[]>): ZoneOverview[] {
  return areas.flatMap((area) =>
    area.zones.map(({ zone, aisles }) => {
      const locations = aisles.flatMap((aisle) => aisle.locations);
      const places = locations.map((location): PlaceState => (location.blocked ? 'blocked' : loadStep(location)));
      const counts: ZoneOverview['counts'] = {};
      for (const place of places) counts[place] = (counts[place] ?? 0) + 1;
      const sum = (pick: (location: Location) => number) => locations.reduce((total, location) => total + pick(location), 0);
      const distinct = (at: Map<string, { id: string }[]>) => new Set(locations.flatMap((location) => (at.get(location.id) ?? []).map((entry) => entry.id))).size;
      const percent = (location: Location) => utilization(location)?.percent ?? 0;
      const fullest = locations.reduce<Location | null>((best, location) => (percent(location) > (best ? percent(best) : 0) ? location : best), null);
      return {
        id: zone.id,
        code: zone.code,
        name: zone.name,
        area: area.label,
        places,
        counts,
        stored: sum((location) => location.load.physicalUnits),
        onTheWay: sum((location) => location.load.pendingIncomingUnits),
        unidentified: sum((location) => location.load.unidentifiedUnits),
        tasks: distinct(tasksAt),
        exceptions: distinct(exceptionsAt),
        fullest: fullest && { code: fullest.code, text: loadText(fullest) },
        rows: locations
          .map((location, index): PlaceRow => {
            const used = utilization(location);
            return {
              id: location.id,
              code: location.code,
              state: places[index]!,
              step: loadStep(location),
              percent: used?.percent ?? null,
              text: loadText(location),
              weightUnknown: used?.weightUnknown ?? false,
              onTheWay: location.load.pendingIncomingUnits,
              unidentified: location.load.unidentifiedUnits,
            };
          })
          .sort(byPressure),
        types: FLOW.filter((type) => locations.some((location) => location.type === type)),
        capabilities: locations.reduce<string[]>((shared, location, index) => (index === 0 ? [...location.capabilities] : shared.filter((tag) => location.capabilities.includes(tag))), []),
      };
    }),
  );
}

/** A zone that should not stay unseen behind a button. */
export const needsALook = (zone: ZoneOverview): boolean => zone.exceptions > 0 || (zone.counts.over ?? 0) > 0 || (zone.counts.blocked ?? 0) > 0;
