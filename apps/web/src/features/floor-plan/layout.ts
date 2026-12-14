import type { Location, LocationType, Zone } from '@wms/contracts';

/** The way goods move through the building. A zone has no function of its own: its locations have. */
export const AREAS = [
  { id: 'in', label: 'In', types: ['RECEIVING', 'QC', 'QUARANTINE'] },
  { id: 'storage', label: 'Storage', types: ['STORAGE'] },
  { id: 'out', label: 'Out', types: ['PACKING', 'STAGING'] },
] as const satisfies readonly { id: string; label: string; types: readonly LocationType[] }[];

const TYPE_ORDER: readonly LocationType[] = AREAS.flatMap((area) => [...area.types]);

export interface Aisle {
  /** Null: no aisle is recorded. It is never guessed from the code. */
  name: string | null;
  locations: Location[];
}
export interface PlanZone {
  zone: Zone;
  locations: Location[];
  aisles: Aisle[];
}
export interface PlanArea {
  id: (typeof AREAS)[number]['id'];
  label: string;
  zones: PlanZone[];
}

const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const byText = (a: string | null, b: string | null): number => (a === b ? 0 : a === null ? 1 : b === null ? -1 : natural.compare(a, b));
const byPosition = (a: Location, b: Location): number => byText(a.spatial.rack, b.spatial.rack) || byText(a.spatial.level, b.spatial.level) || natural.compare(a.code, b.code);

/** The area of most of the zone's locations; on a tie the earlier step of the flow. */
function areaOf(locations: Location[]): PlanArea['id'] {
  const count = (type: LocationType) => locations.filter((location) => location.type === type).length;
  const main = [...TYPE_ORDER].sort((a, b) => count(b) - count(a) || TYPE_ORDER.indexOf(a) - TYPE_ORDER.indexOf(b))[0]!;
  return AREAS.find((area) => (area.types as readonly LocationType[]).includes(main))!.id;
}

function aislesOf(locations: Location[]): Aisle[] {
  const names = [...new Set(locations.map((location) => location.spatial.aisle))].sort(byText);
  return names.map((name) => ({ name, locations: locations.filter((location) => location.spatial.aisle === name).sort(byPosition) }));
}

/**
 * Arranges the configured zones and locations. The same data always gives the same picture; it is
 * a schematic, so recorded coordinates are not used. Zones without a location to show are listed
 * apart, so that nothing disappears.
 */
export function buildPlan(zones: Zone[], locations: Location[]): { areas: PlanArea[]; empty: Zone[] } {
  const filled = [...zones]
    .sort((a, b) => natural.compare(a.code, b.code))
    .map((zone) => ({ zone, locations: locations.filter((location) => location.zoneId === zone.id) }));
  const areas = AREAS.map(({ id, label }) => ({
    id,
    label,
    zones: filled.filter((entry) => entry.locations.length > 0 && areaOf(entry.locations) === id).map((entry) => ({ ...entry, aisles: aislesOf(entry.locations) })),
  }));
  return { areas, empty: filled.filter((entry) => entry.locations.length === 0).map((entry) => entry.zone) };
}
