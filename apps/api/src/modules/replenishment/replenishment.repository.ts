import type { PickingStrategy, ReplenishmentPolicy, ReplenishmentSettings, StorageLocation, WaitingOrder } from '@wms/contracts';
import type { EntityManager } from 'typeorm';
import { toSafeInteger } from '../../db/numbers.js';
import { AppError } from '../../plugins/errors.js';
import { CLAIMING_STATUSES_SQL, REMAINING_SQL } from '../inventory/stock-state.js';

/**
 * Replenishment reads shared by commands (under the warehouse lock) and read models (in a
 * snapshot). Every read is scoped to one warehouse. Nothing here writes.
 */
type Queryable = Pick<EntityManager, 'query'>;

export async function readSettings(db: Queryable, warehouseId: string): Promise<ReplenishmentSettings> {
  const [row] = await db.query<{ picking_strategy: PickingStrategy; replenishment_version: number }[]>(
    `SELECT picking_strategy, replenishment_version FROM wms.warehouses WHERE id = $1`,
    [warehouseId],
  );
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Warehouse not found.');
  return { pickingStrategy: row.picking_strategy, version: row.replenishment_version };
}

export async function pickingStrategy(db: Queryable, warehouseId: string): Promise<PickingStrategy> {
  return (await readSettings(db, warehouseId)).pickingStrategy;
}

/**
 * SKUs whose allocation is restricted to pick faces: in a DEDICATED warehouse, every SKU with at
 * least one enabled policy on a forward-pick location (D-052). Empty for DIRECT warehouses.
 */
export async function dedicatedSkuIds(db: Queryable, warehouseId: string): Promise<Set<string>> {
  const rows = await db.query<{ sku_id: string }[]>(
    `SELECT DISTINCT p.sku_id FROM wms.replenishment_policies p
       JOIN wms.locations l ON l.id = p.location_id
       JOIN wms.warehouses w ON w.id = p.warehouse_id
      WHERE p.warehouse_id = $1 AND p.enabled AND l.forward_pick AND w.picking_strategy = 'DEDICATED'`,
    [warehouseId],
  );
  return new Set(rows.map((row) => row.sku_id));
}

export async function forwardPickLocationIds(db: Queryable, warehouseId: string): Promise<Set<string>> {
  const rows = await db.query<{ id: string }[]>(
    `SELECT id FROM wms.locations WHERE warehouse_id = $1 AND forward_pick`,
    [warehouseId],
  );
  return new Set(rows.map((row) => row.id));
}

// ---------------------------------------------------------------- storage locations

interface StorageLocationRow {
  id: string;
  code: string;
  zone_code: string;
  forward_pick: boolean;
  active: boolean;
  blocked: boolean;
  unit_capacity: number | null;
  max_weight_g: string | null;
  capabilities: string[];
  sku_codes: string[];
  physical_units: string;
  version: number;
}

const STORAGE_LOCATION_SQL = `
  SELECT l.id, l.code, z.code AS zone_code, l.forward_pick, l.active, l.blocked, l.unit_capacity, l.max_weight_g::text,
         l.capabilities, l.version,
         coalesce((SELECT array_agg(DISTINCT s.code ORDER BY s.code) FROM (
            SELECT lt.sku_id FROM wms.inventory_balances b JOIN wms.lots lt ON lt.id = b.lot_id
             WHERE b.location_id = l.id AND b.quantity > 0
            UNION
            SELECT t.sku_id FROM wms.tasks t
             WHERE t.destination_location_id = l.id AND t.status IN ${CLAIMING_STATUSES_SQL} AND ${REMAINING_SQL} > 0
          ) x JOIN wms.skus s ON s.id = x.sku_id), '{}') AS sku_codes,
         (SELECT coalesce(sum(b.quantity), 0)::text FROM wms.inventory_balances b WHERE b.location_id = l.id) AS physical_units
    FROM wms.locations l JOIN wms.zones z ON z.id = l.zone_id
   WHERE l.warehouse_id = $1 AND l.type = 'STORAGE'`;

function toStorageLocation(row: StorageLocationRow): StorageLocation {
  return {
    id: row.id,
    code: row.code,
    zoneCode: row.zone_code,
    forwardPick: row.forward_pick,
    active: row.active,
    blocked: row.blocked,
    unitCapacity: row.unit_capacity,
    maxWeightG: row.max_weight_g === null ? null : toSafeInteger(row.max_weight_g),
    capabilities: row.capabilities,
    skuCodes: row.sku_codes,
    physicalUnits: toSafeInteger(row.physical_units),
    version: row.version,
  };
}

export async function listStorageLocations(db: Queryable, warehouseId: string): Promise<StorageLocation[]> {
  const rows = await db.query<StorageLocationRow[]>(`${STORAGE_LOCATION_SQL} ORDER BY l.code, l.id`, [warehouseId]);
  return rows.map(toStorageLocation);
}

export async function findStorageLocation(db: Queryable, warehouseId: string, locationId: string): Promise<StorageLocation | undefined> {
  const [row] = await db.query<StorageLocationRow[]>(`${STORAGE_LOCATION_SQL} AND l.id = $2`, [warehouseId, locationId]);
  return row ? toStorageLocation(row) : undefined;
}

// ---------------------------------------------------------------- policies

interface PolicyRow {
  id: string;
  sku_id: string;
  sku_code: string;
  sku_name: string;
  location_id: string;
  location_code: string;
  forward_pick: boolean;
  min_quantity: number;
  max_quantity: number;
  enabled: boolean;
  threshold_enabled: boolean;
  demand_enabled: boolean;
  version: number;
  created_at: Date;
  updated_at: Date;
}

const POLICY_SQL = `
  SELECT p.id, p.sku_id, s.code AS sku_code, s.name AS sku_name, p.location_id, l.code AS location_code, l.forward_pick,
         p.min_quantity, p.max_quantity, p.enabled, p.threshold_enabled, p.demand_enabled, p.version, p.created_at, p.updated_at
    FROM wms.replenishment_policies p
    JOIN wms.skus s ON s.id = p.sku_id
    JOIN wms.locations l ON l.id = p.location_id
   WHERE p.warehouse_id = $1`;

function toPolicy(row: PolicyRow): ReplenishmentPolicy {
  return {
    id: row.id,
    sku: { id: row.sku_id, code: row.sku_code, name: row.sku_name },
    location: { id: row.location_id, code: row.location_code, forwardPick: row.forward_pick },
    minQuantity: row.min_quantity,
    maxQuantity: row.max_quantity,
    enabled: row.enabled,
    thresholdEnabled: row.threshold_enabled,
    demandEnabled: row.demand_enabled,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function listPolicies(db: Queryable, warehouseId: string): Promise<ReplenishmentPolicy[]> {
  const rows = await db.query<PolicyRow[]>(`${POLICY_SQL} ORDER BY s.code, l.code, p.id`, [warehouseId]);
  return rows.map(toPolicy);
}

export async function findPolicy(db: Queryable, warehouseId: string, policyId: string): Promise<ReplenishmentPolicy | undefined> {
  const [row] = await db.query<PolicyRow[]>(`${POLICY_SQL} AND p.id = $2`, [warehouseId, policyId]);
  return row ? toPolicy(row) : undefined;
}

export async function requirePolicy(db: Queryable, warehouseId: string, policyId: string): Promise<ReplenishmentPolicy> {
  const policy = await findPolicy(db, warehouseId, policyId);
  if (!policy) throw new AppError(404, 'NOT_FOUND', 'Replenishment policy not found.');
  return policy;
}

// ---------------------------------------------------------------- orders waiting for pick-face stock

/**
 * OPEN orders whose last reservation attempt was held and that contain a SKU restricted to pick
 * faces: they are waiting for replenishment (or for reserve stock). FIFO by creation, then id.
 */
export async function listWaitingOrders(db: Queryable, warehouseId: string, skuId?: string): Promise<WaitingOrder[]> {
  const rows = await db.query<{ id: string; code: string; reserve_failed_reason: string | null; version: number; lines: { skuId: string; skuCode: string; quantity: number }[] }[]>(
    `SELECT o.id, o.code, o.reserve_failed_reason, o.version,
            json_agg(json_build_object('skuId', ol.sku_id, 'skuCode', s.code, 'quantity', ol.requested) ORDER BY ol.position, ol.id) AS lines
       FROM wms.orders o
       JOIN wms.order_lines ol ON ol.order_id = o.id AND ol.active
       JOIN wms.skus s ON s.id = ol.sku_id
      WHERE o.warehouse_id = $1 AND o.lifecycle = 'OPEN' AND o.reserve_failed_reason IS NOT NULL
        AND EXISTS (SELECT FROM wms.order_lines x JOIN wms.replenishment_policies p ON p.sku_id = x.sku_id AND p.enabled
                     WHERE x.order_id = o.id AND x.active AND ($2::uuid IS NULL OR x.sku_id = $2::uuid))
      GROUP BY o.id
      ORDER BY o.created_at, o.id`,
    [warehouseId, skuId ?? null],
  );
  return rows.map((row) => ({ id: row.id, code: row.code, holdReason: row.reserve_failed_reason, version: row.version, lines: row.lines }));
}
