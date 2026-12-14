import type { Location, LocationLoad, Sku, Zone } from '@wms/contracts';
import { toSafeInteger } from '../../db/numbers.js';
import type { LocationLoadState } from '../inventory/stock-state.js';
import type { LocationRecord, SkuRecord, ZoneRecord } from './catalog.repository.js';

export function zoneDto(zone: ZoneRecord, locationCount: number): Zone {
  return { id: zone.id, code: zone.code, name: zone.name, locationCount, version: zone.version };
}

const toNumber = (value: bigint | null): number | null => (value === null ? null : toSafeInteger(value));

export function toLoadDto(load: LocationLoadState): LocationLoad {
  return {
    physicalUnits: toSafeInteger(load.physicalUnits),
    unidentifiedUnits: toSafeInteger(load.unidentifiedUnits),
    pendingIncomingUnits: toSafeInteger(load.pendingUnits),
    effectiveUnits: toSafeInteger(load.effectiveUnits),
    physicalWeightG: toNumber(load.physicalGrams),
    pendingIncomingWeightG: toNumber(load.pendingGrams),
    effectiveWeightG: toNumber(load.effectiveGrams),
    skuCount: load.skuIds.size,
  };
}

export function toLocationDto(location: LocationRecord, load: LocationLoadState): Location {
  return { ...location, load: toLoadDto(load) };
}

export function toSkuDto(sku: SkuRecord): Sku {
  return { ...sku };
}
