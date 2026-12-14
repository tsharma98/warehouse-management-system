import type {
  Balance,
  BalanceList,
  InventorySummary,
  LotList,
  LotOrigin,
  Movement,
  MovementList,
  SkuStock,
  StockCondition,
  balanceListQuerySchema,
  lotListQuerySchema,
  movementListQuerySchema,
} from '@wms/contracts';
import { stockConditionSchema } from '@wms/contracts';
import type { EntityManager } from 'typeorm';
import type { z } from 'zod';
import { toSafeInteger, trimDecimal } from '../../db/numbers.js';
import { balanceStateSql, toBalanceState, type BalanceStateRow } from './stock-state.js';

/**
 * Inventory read models (FR-005). Run inside `readSnapshot` with the warehouse's business date for
 * the read instant; derived states (eligible, expired, frozen, available) are computed, never
 * written (ARCHITECTURE §5: GET shows computed expired backing, no writes).
 */

type BalanceQuery = z.infer<typeof balanceListQuerySchema>;
type MovementQuery = z.infer<typeof movementListQuerySchema>;
type LotQuery = z.infer<typeof lotListQuerySchema>;

const int = (value: unknown) => toSafeInteger(value as string | number | null);

export async function inventorySummary(
  db: EntityManager,
  warehouseId: string,
  businessDate: string,
  skuId?: string,
): Promise<InventorySummary> {
  const conditionSums = stockConditionSchema.options
    .map((condition) => `sum(quantity) FILTER (WHERE condition = '${condition}') AS "c_${condition}"`)
    .join(',\n');
  const rows = await db.query<Record<string, unknown>[]>(
    `WITH bs AS (
       SELECT x.*, cardinality(x.ineligible_reasons) = 0 AS eligible,
              'EXPIRED' = ANY (x.ineligible_reasons) AS expired,
              'FROZEN' = ANY (x.ineligible_reasons) AS frozen
         FROM (${balanceStateSql('$2')}) x
        WHERE x.warehouse_id = $1
     ), stock AS (
       SELECT sku_id,
              sum(quantity) AS physical,
              ${conditionSums},
              sum(quantity) FILTER (WHERE eligible) AS eligible,
              sum(CASE WHEN eligible THEN greatest(0, quantity - reserved - claimed) ELSE 0 END) AS available,
              sum(reserved) FILTER (WHERE NOT eligible) AS reserved_ineligible,
              sum(quantity) FILTER (WHERE expired) AS expired,
              sum(quantity) FILTER (WHERE frozen) AS frozen,
              sum(quantity) FILTER (WHERE commitment_id IS NOT NULL AND expired) AS fulfilment_expired
         FROM bs GROUP BY sku_id
     ), committed AS (
       SELECT lt.sku_id, sum(c.s) AS s, sum(c.f) AS f, sum(c.d) AS d
         FROM wms.commitments c JOIN wms.lots lt ON lt.id = c.lot_id
        WHERE c.warehouse_id = $1 GROUP BY lt.sku_id
     )
     SELECT s.id, s.code, s.name, s.expiry_tracked, stock.*, committed.s, committed.f, committed.d
       FROM wms.skus s
       LEFT JOIN stock ON stock.sku_id = s.id
       LEFT JOIN committed ON committed.sku_id = s.id
      WHERE s.warehouse_id = $1 AND ($3::uuid IS NULL OR s.id = $3)
      ORDER BY s.code`,
    [warehouseId, businessDate, skuId ?? null],
  );
  const skus: SkuStock[] = rows.map((row) => {
    const byCondition = Object.fromEntries(
      stockConditionSchema.options.map((condition) => [condition, int(row[`c_${condition}`])]),
    ) as Record<StockCondition, number>;
    return {
      skuId: row.id as string,
      skuCode: row.code as string,
      skuName: row.name as string,
      expiryTracked: row.expiry_tracked as boolean,
      physical: int(row.physical),
      byCondition,
      restricted: byCondition.QC_HOLD + byCondition.REJECTED + byCondition.DAMAGED + byCondition.RESTRICTED,
      eligible: int(row.eligible),
      reserved: int(row.s),
      reservedIneligible: int(row.reserved_ineligible),
      available: int(row.available),
      fulfilmentCustody: int(row.f),
      fulfilmentCustodyExpired: int(row.fulfilment_expired),
      deficit: int(row.d),
      expired: int(row.expired),
      frozen: int(row.frozen),
    };
  });
  const [unidentified] = await db.query<{ units: string | null; exceptions: number }[]>(
    `SELECT sum(unidentified_remaining) AS units, count(*) FILTER (WHERE unidentified_remaining > 0)::int AS exceptions
       FROM wms.exceptions WHERE warehouse_id = $1`,
    [warehouseId],
  );
  return {
    businessDate,
    skus,
    unidentified: { units: int(unidentified?.units ?? null), exceptions: unidentified?.exceptions ?? 0 },
  };
}

function toBalanceDto(row: BalanceStateRow): Balance {
  const state = toBalanceState(row);
  return {
    id: state.id,
    locationId: state.locationId,
    locationCode: state.locationCode,
    locationType: state.locationType,
    lotId: state.lotId,
    skuId: state.skuId,
    skuCode: state.skuCode,
    batchCode: state.batchCode,
    expiryDate: state.expiryDate,
    receivedAt: state.receivedAt?.toISOString() ?? null,
    condition: state.condition,
    commitmentId: state.commitmentId,
    quantity: state.quantity,
    reserved: state.reserved,
    claimed: state.claimed,
    available: state.available,
    eligible: state.eligible,
    ineligibleReasons: state.ineligibleReasons,
    version: state.version,
  };
}

export async function listBalances(
  db: EntityManager,
  warehouseId: string,
  businessDate: string,
  query: BalanceQuery,
): Promise<BalanceList> {
  const params: unknown[] = [warehouseId, businessDate];
  const where = ['bs.warehouse_id = $1'];
  if (query.skuId) where.push(`bs.sku_id = $${params.push(query.skuId)}`);
  if (query.locationId) where.push(`bs.location_id = $${params.push(query.locationId)}`);
  if (query.lotId) where.push(`bs.lot_id = $${params.push(query.lotId)}`);
  if (query.condition) where.push(`bs.condition = $${params.push(query.condition)}`);
  if (!query.includeEmpty) where.push('bs.quantity > 0');
  const filter = where.join(' AND ');
  const from = `FROM (${balanceStateSql('$2')}) bs WHERE ${filter}`;
  const [count] = await db.query<{ n: number }[]>(`SELECT count(*)::int AS n ${from}`, params);
  const rows = await db.query<BalanceStateRow[]>(
    `SELECT bs.* ${from}
      ORDER BY bs.sku_code, bs.location_code, bs.expiry_date NULLS LAST, bs.received_at, bs.id
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  return { businessDate, items: rows.map(toBalanceDto), page: { limit: query.limit, offset: query.offset, total: count?.n ?? 0 } };
}

interface MovementRow {
  id: string;
  type: Movement['type'];
  quantity: number;
  lot_id: string;
  sku_id: string;
  sku_code: string;
  batch_code: string | null;
  expiry_date: string | null;
  source_balance_id: string | null;
  source_location_id: string | null;
  source_location_code: string | null;
  source_condition: StockCondition | null;
  source_commitment_id: string | null;
  destination_balance_id: string | null;
  destination_location_id: string | null;
  destination_location_code: string | null;
  destination_condition: StockCondition | null;
  destination_commitment_id: string | null;
  task_id: string | null;
  exception_id: string | null;
  unit_cost_snapshot: string | null;
  operation_id: string;
  command: string;
  reason: string | null;
  actor_user_id: string;
  actor_display_name: string;
  created_at: Date;
}

function endpoint(
  balanceId: string | null,
  locationId: string | null,
  locationCode: string | null,
  condition: StockCondition | null,
  commitmentId: string | null,
): Movement['source'] {
  if (balanceId === null || locationId === null || locationCode === null || condition === null) return null;
  return { balanceId, locationId, locationCode, condition, commitmentId };
}

export async function listMovements(db: EntityManager, warehouseId: string, query: MovementQuery): Promise<MovementList> {
  const params: unknown[] = [warehouseId];
  const where = ['m.warehouse_id = $1'];
  if (query.skuId) where.push(`lt.sku_id = $${params.push(query.skuId)}`);
  if (query.lotId) where.push(`m.lot_id = $${params.push(query.lotId)}`);
  if (query.type) where.push(`m.type = $${params.push(query.type)}`);
  if (query.locationId) {
    const index = params.push(query.locationId);
    where.push(`(sb.location_id = $${index} OR db.location_id = $${index})`);
  }
  const joins = `FROM wms.inventory_movements m
      JOIN wms.lots lt ON lt.id = m.lot_id
      JOIN wms.skus s ON s.id = lt.sku_id
      LEFT JOIN wms.inventory_balances sb ON sb.id = m.source_balance_id
      LEFT JOIN wms.locations sl ON sl.id = sb.location_id
      LEFT JOIN wms.inventory_balances db ON db.id = m.destination_balance_id
      LEFT JOIN wms.locations dl ON dl.id = db.location_id
      JOIN wms.operations o ON o.id = m.operation_id
      JOIN wms.users u ON u.id = o.actor_user_id
     WHERE ${where.join(' AND ')}`;
  const [count] = await db.query<{ n: number }[]>(`SELECT count(*)::int AS n ${joins}`, params);
  const rows = await db.query<MovementRow[]>(
    `SELECT m.id, m.type, m.quantity, m.lot_id, lt.sku_id, s.code AS sku_code, lt.batch_code, lt.expiry_date,
            sb.id AS source_balance_id, sb.location_id AS source_location_id, sl.code AS source_location_code,
            sb.condition AS source_condition, sb.commitment_id AS source_commitment_id,
            db.id AS destination_balance_id, db.location_id AS destination_location_id, dl.code AS destination_location_code,
            db.condition AS destination_condition, db.commitment_id AS destination_commitment_id,
            m.task_id, m.exception_id, m.unit_cost_snapshot, m.operation_id, o.command, o.reason,
            o.actor_user_id, u.display_name AS actor_display_name, m.created_at
       ${joins}
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  return {
    items: rows.map((row) => ({
      id: row.id,
      type: row.type,
      quantity: row.quantity,
      lotId: row.lot_id,
      skuId: row.sku_id,
      skuCode: row.sku_code,
      batchCode: row.batch_code,
      expiryDate: row.expiry_date,
      source: endpoint(row.source_balance_id, row.source_location_id, row.source_location_code, row.source_condition, row.source_commitment_id),
      destination: endpoint(
        row.destination_balance_id,
        row.destination_location_id,
        row.destination_location_code,
        row.destination_condition,
        row.destination_commitment_id,
      ),
      taskId: row.task_id,
      exceptionId: row.exception_id,
      unitCostSnapshot: trimDecimal(row.unit_cost_snapshot),
      operationId: row.operation_id,
      command: row.command,
      reason: row.reason,
      actor: { userId: row.actor_user_id, displayName: row.actor_display_name },
      createdAt: row.created_at.toISOString(),
    })),
    page: { limit: query.limit, offset: query.offset, total: count?.n ?? 0 },
  };
}

export async function listLots(db: EntityManager, warehouseId: string, businessDate: string, query: LotQuery): Promise<LotList> {
  const params: unknown[] = [warehouseId];
  const where = ['lt.warehouse_id = $1'];
  if (query.skuId) where.push(`lt.sku_id = $${params.push(query.skuId)}`);
  const filter = where.join(' AND ');
  const [count] = await db.query<{ n: number }[]>(`SELECT count(*)::int AS n FROM wms.lots lt WHERE ${filter}`, params);
  const date = `$${params.length + 1}`;
  const rows = await db.query<
    {
      id: string;
      sku_id: string;
      sku_code: string;
      origin: LotOrigin;
      batch_code: string | null;
      expiry_date: string | null;
      received_at: Date | null;
      discovered_at: Date | null;
      inbound_line_id: string | null;
      provenance_exception_id: string | null;
      physical: string | null;
      expired: boolean;
    }[]
  >(
    `SELECT lt.id, lt.sku_id, s.code AS sku_code, lt.origin, lt.batch_code, lt.expiry_date, lt.received_at,
            lt.discovered_at, lt.inbound_line_id, lt.provenance_exception_id,
            (SELECT sum(b.quantity) FROM wms.inventory_balances b WHERE b.lot_id = lt.id) AS physical,
            coalesce(lt.expiry_date <= ${date}::date, false) AS expired
       FROM wms.lots lt JOIN wms.skus s ON s.id = lt.sku_id
      WHERE ${filter}
      ORDER BY lt.received_at DESC NULLS LAST, lt.id DESC
      LIMIT $${params.length + 2} OFFSET $${params.length + 3}`,
    [...params, businessDate, query.limit, query.offset],
  );
  return {
    businessDate,
    items: rows.map((row) => ({
      id: row.id,
      skuId: row.sku_id,
      skuCode: row.sku_code,
      origin: row.origin,
      batchCode: row.batch_code,
      expiryDate: row.expiry_date,
      receivedAt: row.received_at?.toISOString() ?? null,
      discoveredAt: row.discovered_at?.toISOString() ?? null,
      inboundLineId: row.inbound_line_id,
      provenanceExceptionId: row.provenance_exception_id,
      physical: int(row.physical),
      expired: row.expired,
    })),
    page: { limit: query.limit, offset: query.offset, total: count?.n ?? 0 },
  };
}
