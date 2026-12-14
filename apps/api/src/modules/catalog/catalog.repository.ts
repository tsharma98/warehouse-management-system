import type { LocationType, Spatial } from '@wms/contracts';
import type { EntityManager } from 'typeorm';
import { trimDecimal, toSafeInteger } from '../../db/numbers.js';

/** Row readers for master data, always scoped to one warehouse (a foreign id reads as missing). */

type Queryable = Pick<EntityManager, 'query'>;

export interface ZoneRecord {
  id: string;
  code: string;
  name: string;
  version: number;
}

export interface LocationRecord {
  id: string;
  zoneId: string;
  zoneCode: string;
  code: string;
  type: LocationType;
  active: boolean;
  blocked: boolean;
  capabilities: string[];
  unitCapacity: number | null;
  maxWeightG: number | null;
  spatial: Spatial;
  version: number;
}

export interface SkuRecord {
  id: string;
  code: string;
  name: string;
  batchTracked: boolean;
  expiryTracked: boolean;
  requiredCapabilities: string[];
  unitWeightG: number | null;
  unitCost: string | null;
  active: boolean;
  identifiers: string[];
  version: number;
}

export const LOCATION_COLUMNS = `l.id, l.zone_id, z.code AS zone_code, l.code, l.type, l.active, l.blocked, l.capabilities,
  l.unit_capacity, l.max_weight_g, l.x, l.y, l.z, l.width, l.height, l.depth, l.aisle, l.rack, l.level, l.version`;

export interface LocationRow {
  id: string;
  zone_id: string;
  zone_code: string;
  code: string;
  type: LocationType;
  active: boolean;
  blocked: boolean;
  capabilities: string[];
  unit_capacity: number | null;
  max_weight_g: string | null;
  x: string | null;
  y: string | null;
  z: string | null;
  width: string | null;
  height: string | null;
  depth: string | null;
  aisle: string | null;
  rack: string | null;
  level: string | null;
  version: number;
}

export function toLocationRecord(row: LocationRow): LocationRecord {
  return {
    id: row.id,
    zoneId: row.zone_id,
    zoneCode: row.zone_code,
    code: row.code,
    type: row.type,
    active: row.active,
    blocked: row.blocked,
    capabilities: row.capabilities,
    unitCapacity: row.unit_capacity,
    maxWeightG: row.max_weight_g === null ? null : toSafeInteger(row.max_weight_g),
    spatial: {
      x: trimDecimal(row.x),
      y: trimDecimal(row.y),
      z: trimDecimal(row.z),
      width: trimDecimal(row.width),
      height: trimDecimal(row.height),
      depth: trimDecimal(row.depth),
      aisle: row.aisle,
      rack: row.rack,
      level: row.level,
    },
    version: row.version,
  };
}

export const SKU_COLUMNS = `s.id, s.code, s.name, s.batch_tracked, s.expiry_tracked, s.required_capabilities,
  s.unit_weight_g, s.unit_cost, s.active, s.version,
  coalesce((SELECT array_agg(i.identifier ORDER BY i.identifier) FROM wms.sku_identifiers i
             WHERE i.sku_id = s.id AND i.active), '{}') AS identifiers`;

export interface SkuRow {
  id: string;
  code: string;
  name: string;
  batch_tracked: boolean;
  expiry_tracked: boolean;
  required_capabilities: string[];
  unit_weight_g: number | null;
  unit_cost: string | null;
  active: boolean;
  version: number;
  identifiers: string[];
}

export function toSkuRecord(row: SkuRow): SkuRecord {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    batchTracked: row.batch_tracked,
    expiryTracked: row.expiry_tracked,
    requiredCapabilities: row.required_capabilities,
    unitWeightG: row.unit_weight_g,
    unitCost: trimDecimal(row.unit_cost),
    active: row.active,
    identifiers: row.identifiers,
    version: row.version,
  };
}

export async function findZone(db: Queryable, warehouseId: string, zoneId: string): Promise<ZoneRecord | undefined> {
  const [row] = await db.query<ZoneRecord[]>(
    `SELECT id, code, name, version FROM wms.zones WHERE warehouse_id = $1 AND id = $2`,
    [warehouseId, zoneId],
  );
  return row;
}

export async function findLocation(
  db: Queryable,
  warehouseId: string,
  locationId: string,
): Promise<LocationRecord | undefined> {
  const [row] = await db.query<LocationRow[]>(
    `SELECT ${LOCATION_COLUMNS} FROM wms.locations l JOIN wms.zones z ON z.id = l.zone_id
      WHERE l.warehouse_id = $1 AND l.id = $2`,
    [warehouseId, locationId],
  );
  return row ? toLocationRecord(row) : undefined;
}

export async function findSku(db: Queryable, warehouseId: string, skuId: string): Promise<SkuRecord | undefined> {
  const [row] = await db.query<SkuRow[]>(`SELECT ${SKU_COLUMNS} FROM wms.skus s WHERE s.warehouse_id = $1 AND s.id = $2`, [
    warehouseId,
    skuId,
  ]);
  return row ? toSkuRecord(row) : undefined;
}

/** Whether a location's capabilities satisfy every capability a SKU requires. */
export function isCompatible(locationCapabilities: readonly string[], requiredCapabilities: readonly string[]): boolean {
  return requiredCapabilities.every((tag) => locationCapabilities.includes(tag));
}
