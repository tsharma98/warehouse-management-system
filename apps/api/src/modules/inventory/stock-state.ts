import type { IneligibilityReason, StockCondition } from '@wms/contracts';
import type { EntityManager } from 'typeorm';
import { toBigInt, toSafeInteger } from '../../db/numbers.js';

/**
 * Derived stock state shared by commands (under the warehouse lock) and read models (in a
 * snapshot). Nothing here writes.
 *
 * Claims (ARCHITECTURE §2, D-021): a task in OPEN, IN_PROGRESS or EXCEPTION claims its remaining
 * quantity (planned − confirmed − closed_short):
 * - at its destination location, as pending incoming occupancy and weight;
 * - at its source balance, as an independent source claim, except PICK, whose source claim is the
 *   commitment's S (never subtracted twice).
 * Frozen: a balance referenced by an OPEN exception is doubtful and not eligible for new allocation.
 * Blocked locations (D-035) prohibit new allocation; their stock and commitments stay accountable.
 */

export const CLAIMING_STATUSES_SQL = `('OPEN', 'IN_PROGRESS', 'EXCEPTION')`;
export const REMAINING_SQL = `(t.planned - t.confirmed - t.closed_short)`;

type Queryable = Pick<EntityManager, 'query'>;

/**
 * One row per balance with its lot, location and SKU identity, S backed by it, independent source
 * claims and the reasons it is not eligible on business date `$dateParam`. Embed as a subquery.
 */
export function balanceStateSql(dateParam: string): string {
  return `
    SELECT b.id, b.warehouse_id, b.location_id, b.lot_id, b.condition, b.commitment_id, b.quantity, b.version,
           lt.sku_id, lt.batch_code, lt.expiry_date, lt.received_at, lt.discovered_at,
           l.code AS location_code, l.type AS location_type, s.code AS sku_code,
           coalesce(rs.reserved, 0) AS reserved,
           coalesce(cl.claimed, 0) AS claimed,
           array_remove(ARRAY[
             CASE WHEN b.condition <> 'ACCEPTED' THEN 'NOT_ACCEPTED' END,
             CASE WHEN l.type <> 'STORAGE' THEN 'NOT_STORAGE' END,
             CASE WHEN NOT l.active THEN 'LOCATION_INACTIVE' END,
             CASE WHEN l.blocked THEN 'LOCATION_BLOCKED' END,
             CASE WHEN NOT (l.capabilities @> s.required_capabilities) THEN 'INCOMPATIBLE_LOCATION' END,
             CASE WHEN b.commitment_id IS NOT NULL THEN 'COMMITTED_CUSTODY' END,
             CASE WHEN lt.expiry_date IS NOT NULL AND lt.expiry_date <= ${dateParam}::date THEN 'EXPIRED' END,
             CASE WHEN EXISTS (SELECT FROM wms.exceptions e WHERE e.balance_id = b.id AND e.status = 'OPEN')
                  THEN 'FROZEN' END,
             CASE WHEN (s.batch_tracked AND lt.batch_code IS NULL) OR (s.expiry_tracked AND lt.expiry_date IS NULL)
                  THEN 'MISSING_METADATA' END
           ]::text[], NULL) AS ineligible_reasons
      FROM wms.inventory_balances b
      JOIN wms.lots lt ON lt.id = b.lot_id
      JOIN wms.locations l ON l.id = b.location_id
      JOIN wms.skus s ON s.id = lt.sku_id
      LEFT JOIN LATERAL (
        SELECT sum(c.s) AS reserved FROM wms.commitments c WHERE c.source_balance_id = b.id
      ) rs ON true
      LEFT JOIN LATERAL (
        SELECT sum(${REMAINING_SQL}) AS claimed FROM wms.tasks t
         WHERE t.source_balance_id = b.id AND t.type <> 'PICK' AND t.status IN ${CLAIMING_STATUSES_SQL}
      ) cl ON true`;
}

export interface BalanceStateRow {
  id: string;
  warehouse_id: string;
  location_id: string;
  lot_id: string;
  condition: StockCondition;
  commitment_id: string | null;
  quantity: number;
  version: number;
  sku_id: string;
  batch_code: string | null;
  expiry_date: string | null;
  received_at: Date | null;
  discovered_at: Date | null;
  location_code: string;
  location_type: string;
  sku_code: string;
  reserved: string | number;
  claimed: string | number;
  ineligible_reasons: IneligibilityReason[];
}

export interface BalanceState {
  id: string;
  locationId: string;
  locationCode: string;
  locationType: string;
  lotId: string;
  skuId: string;
  skuCode: string;
  batchCode: string | null;
  expiryDate: string | null;
  /** Null only for an ADJUSTMENT layer of unknown receipt age (D-035). */
  receivedAt: Date | null;
  discoveredAt: Date | null;
  condition: StockCondition;
  commitmentId: string | null;
  quantity: number;
  version: number;
  /** S of commitments backed by this balance. */
  reserved: number;
  /** Remaining quantity of active independent source claims. */
  claimed: number;
  ineligibleReasons: IneligibilityReason[];
  eligible: boolean;
  /** max(0, quantity − reserved − claimed) when eligible, else 0. */
  available: number;
  frozen: boolean;
}

export function toBalanceState(row: BalanceStateRow): BalanceState {
  const reserved = toSafeInteger(row.reserved);
  const claimed = toSafeInteger(row.claimed);
  const eligible = row.ineligible_reasons.length === 0;
  return {
    id: row.id,
    locationId: row.location_id,
    locationCode: row.location_code,
    locationType: row.location_type,
    lotId: row.lot_id,
    skuId: row.sku_id,
    skuCode: row.sku_code,
    batchCode: row.batch_code,
    expiryDate: row.expiry_date,
    receivedAt: row.received_at,
    discoveredAt: row.discovered_at,
    condition: row.condition,
    commitmentId: row.commitment_id,
    quantity: row.quantity,
    version: row.version,
    reserved,
    claimed,
    ineligibleReasons: row.ineligible_reasons,
    eligible,
    available: eligible ? Math.max(0, row.quantity - reserved - claimed) : 0,
    frozen: row.ineligible_reasons.includes('FROZEN'),
  };
}

/** The derived state of one balance of the warehouse, or undefined. */
export async function findBalanceState(
  db: Queryable,
  warehouseId: string,
  balanceId: string,
  businessDate: string,
): Promise<BalanceState | undefined> {
  const [row] = await db.query<BalanceStateRow[]>(
    `SELECT * FROM (${balanceStateSql('$3')}) bs WHERE bs.warehouse_id = $1 AND bs.id = $2`,
    [warehouseId, balanceId, businessDate],
  );
  return row ? toBalanceState(row) : undefined;
}

/**
 * Eligible balances of a SKU with available quantity, in allocation order (BP-05/BP-06): FEFO
 * (expiry, receipt time, balance id) for expiry-tracked SKUs; FIFO (receipt time, balance id)
 * otherwise. Eligible lots of one SKU either all have an expiry or none (lot tracking trigger;
 * an expiry-controlled lot without one is MISSING_METADATA), so one ordering expresses both rules.
 * D-035: layers of unknown receipt age sort after known-age layers, then by discovery time and
 * balance id.
 */
export async function eligibleStock(
  db: Queryable,
  warehouseId: string,
  skuId: string,
  businessDate: string,
): Promise<BalanceState[]> {
  const rows = await db.query<BalanceStateRow[]>(
    `SELECT * FROM (${balanceStateSql('$3')}) bs
      WHERE bs.warehouse_id = $1 AND bs.sku_id = $2 AND cardinality(bs.ineligible_reasons) = 0
        AND bs.quantity - bs.reserved - bs.claimed > 0
      ORDER BY bs.expiry_date NULLS LAST, bs.received_at NULLS LAST, bs.discovered_at NULLS LAST, bs.id`,
    [warehouseId, skuId, businessDate],
  );
  return rows.map(toBalanceState);
}

// ---------------------------------------------------------------- location load

/**
 * Per location: physical SKU stock, unidentified custody and pending incoming claims, with weight
 * from the current SKU unit weights. `$1` = warehouse id; `filter` restricts locations (alias l).
 */
export function locationLoadSql(filter = 'true'): string {
  return `
    SELECT l.id AS location_id,
           coalesce(p.units, 0) AS physical_units,
           p.grams AS physical_grams,
           coalesce(p.unknown_weight, false) AS physical_weight_unknown,
           coalesce(p.sku_ids, '{}') AS physical_sku_ids,
           coalesce(q.units, 0) AS pending_units,
           q.grams AS pending_grams,
           coalesce(q.unknown_weight, false) AS pending_weight_unknown,
           coalesce(q.sku_ids, '{}') AS pending_sku_ids,
           coalesce(u.units, 0) AS unidentified_units
      FROM wms.locations l
      LEFT JOIN LATERAL (
        SELECT sum(b.quantity) AS units,
               sum(b.quantity::bigint * s.unit_weight_g) AS grams,
               bool_or(s.unit_weight_g IS NULL) AS unknown_weight,
               array_agg(DISTINCT lt.sku_id) AS sku_ids
          FROM wms.inventory_balances b
          JOIN wms.lots lt ON lt.id = b.lot_id
          JOIN wms.skus s ON s.id = lt.sku_id
         WHERE b.location_id = l.id AND b.quantity > 0
      ) p ON true
      LEFT JOIN LATERAL (
        SELECT sum(${REMAINING_SQL}) AS units,
               sum(${REMAINING_SQL}::bigint * s.unit_weight_g) AS grams,
               bool_or(s.unit_weight_g IS NULL) AS unknown_weight,
               array_agg(DISTINCT t.sku_id) AS sku_ids
          FROM wms.tasks t
          JOIN wms.skus s ON s.id = t.sku_id
         WHERE t.destination_location_id = l.id AND t.status IN ${CLAIMING_STATUSES_SQL} AND ${REMAINING_SQL} > 0
      ) q ON true
      LEFT JOIN LATERAL (
        SELECT sum(e.unidentified_remaining) AS units
          FROM wms.exceptions e
         WHERE e.location_id = l.id AND e.unidentified_remaining > 0
      ) u ON true
     WHERE l.warehouse_id = $1 AND ${filter}`;
}

export interface LocationLoadRow {
  location_id: string;
  physical_units: string | number;
  physical_grams: string | null;
  physical_weight_unknown: boolean;
  physical_sku_ids: string[];
  pending_units: string | number;
  pending_grams: string | null;
  pending_weight_unknown: boolean;
  pending_sku_ids: string[];
  unidentified_units: string | number;
}

/** Exact load of one location. Weights are null when unknown (never treated as zero, BP-01). */
export interface LocationLoadState {
  physicalUnits: bigint;
  unidentifiedUnits: bigint;
  pendingUnits: bigint;
  effectiveUnits: bigint;
  physicalGrams: bigint | null;
  pendingGrams: bigint | null;
  effectiveGrams: bigint | null;
  /** SKUs physically present or incoming. */
  skuIds: Set<string>;
  /** SKUs with pending incoming claims. */
  pendingSkuIds: Set<string>;
  physicalSkuIds: Set<string>;
}

export function toLocationLoad(row: LocationLoadRow): LocationLoadState {
  const physicalUnits = toBigInt(row.physical_units) ?? 0n;
  const pendingUnits = toBigInt(row.pending_units) ?? 0n;
  const unidentifiedUnits = toBigInt(row.unidentified_units) ?? 0n;
  // Unidentified goods have no known weight; any SKU without a unit weight makes the total unknown.
  const physicalGrams =
    row.physical_weight_unknown || unidentifiedUnits > 0n ? null : (toBigInt(row.physical_grams) ?? 0n);
  const pendingGrams = row.pending_weight_unknown ? null : (toBigInt(row.pending_grams) ?? 0n);
  return {
    physicalUnits,
    unidentifiedUnits,
    pendingUnits,
    effectiveUnits: physicalUnits + unidentifiedUnits + pendingUnits,
    physicalGrams,
    pendingGrams,
    effectiveGrams: physicalGrams === null || pendingGrams === null ? null : physicalGrams + pendingGrams,
    skuIds: new Set([...row.physical_sku_ids, ...row.pending_sku_ids]),
    pendingSkuIds: new Set(row.pending_sku_ids),
    physicalSkuIds: new Set(row.physical_sku_ids),
  };
}

export async function locationLoad(db: Queryable, warehouseId: string, locationId: string): Promise<LocationLoadState> {
  const [row] = await db.query<LocationLoadRow[]>(locationLoadSql('l.id = $2'), [warehouseId, locationId]);
  if (!row) throw new Error(`Location ${locationId} not found in warehouse ${warehouseId}.`);
  return toLocationLoad(row);
}
