import type { PlanningReport } from '@wms/contracts';

type LocationLoad = PlanningReport['locations'][number];

/** The location's tighter limit as a percentage; null when it has no known utilization. */
export function highestUtilization(location: LocationLoad): number | null {
  const known = [location.unitUtilizationPct, location.weightUtilizationPct].filter((value) => value !== null).map(Number);
  return known.length === 0 ? null : Math.max(...known);
}

/** Fullest first; locations without a known utilization last, by code. */
export function byUtilization(locations: LocationLoad[]): LocationLoad[] {
  return [...locations].sort((a, b) => (highestUtilization(b) ?? -1) - (highestUtilization(a) ?? -1) || a.code.localeCompare(b.code));
}
