import type { Location } from '@wms/contracts';

type Measured = Pick<Location, 'unitCapacity' | 'maxWeightG' | 'load'>;

export interface Utilization {
  /** Percent of the tighter limit. */
  percent: number;
  by: 'units' | 'weight';
  /** A weight limit exists, but the weight is unknown: the real utilization may be higher. */
  weightUnknown: boolean;
}

/**
 * Share of the tighter known limit. Counts stored, unidentified and incoming goods, like every
 * capacity check on the server. Null when no limit has a known load: unknown is never 0%.
 */
export function utilization({ unitCapacity, maxWeightG, load }: Measured): Utilization | null {
  const weightUnknown = maxWeightG !== null && load.effectiveWeightG === null;
  const units = unitCapacity === null ? null : (load.effectiveUnits * 100) / unitCapacity;
  const weight = maxWeightG === null || load.effectiveWeightG === null ? null : (load.effectiveWeightG * 100) / maxWeightG;
  if (units === null && weight === null) return null;
  return (weight ?? -1) > (units ?? -1) ? { percent: weight!, by: 'weight', weightUnknown } : { percent: units!, by: 'units', weightUnknown };
}

/** Whole percent that never hides a limit: 99.9 is not "100%", and 100.1 is not "100%" either. */
export function percentText(percent: number): string {
  if (percent > 0 && percent < 1) return 'below 1%';
  return `${percent > 100 ? Math.ceil(percent) : Math.floor(percent)}%`;
}

export type LoadStep = 'empty' | 'low' | 'medium' | 'high' | 'near' | 'over' | 'unknown';

/** Colour step of a location. 85% and 100% are the thresholds of the planning advice. */
export function loadStep(location: Measured): LoadStep {
  const used = utilization(location);
  if (location.load.effectiveUnits === 0 && (used === null || used.percent === 0)) return 'empty';
  if (used === null) return 'unknown';
  if (used.percent > 100) return 'over';
  if (used.percent >= 85) return 'near';
  return used.percent >= 50 ? 'high' : used.percent >= 25 ? 'medium' : 'low';
}

export const units = (count: number): string => `${count} ${count === 1 ? 'unit' : 'units'}`;

/** The load in a few words, for the tile. */
export function loadText(location: Measured): string {
  const step = loadStep(location);
  if (step === 'empty') return 'Empty';
  const used = utilization(location);
  if (used === null) return `${units(location.load.effectiveUnits)}, ${location.unitCapacity === null && location.maxWeightG === null ? 'no limit' : 'weight unknown'}`;
  return `${percentText(used.percent)} of ${used.by}`;
}

export interface ZoneTotals {
  /** Load and limit in units, over the locations that have a unit limit. */
  used: number;
  limit: number;
  withoutLimit: number;
  blocked: number;
}

/** A sum for orientation. The system enforces limits per location, not per zone. */
export function zoneTotals(locations: Location[]): ZoneTotals {
  const limited = locations.filter((location) => location.unitCapacity !== null);
  return {
    used: limited.reduce((sum, location) => sum + location.load.effectiveUnits, 0),
    limit: limited.reduce((sum, location) => sum + location.unitCapacity!, 0),
    withoutLimit: locations.length - limited.length,
    blocked: locations.filter((location) => location.blocked).length,
  };
}
