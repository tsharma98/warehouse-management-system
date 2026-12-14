import type {
  InboundOrderDetail,
  InboundOrderList,
  InboundOrderStatus,
  InboundOrderSummary,
  PutawayDestination,
  StockCondition,
  inboundOrderListQuerySchema,
} from '@wms/contracts';
import type { EntityManager } from 'typeorm';
import type { z } from 'zod';
import { toSafeInteger } from '../../db/numbers.js';
import { AppError } from '../../plugins/errors.js';
import { assertPlacement } from '../inventory/placement.js';
import { CLAIMING_STATUSES_SQL, findBalanceState, locationLoad, REMAINING_SQL } from '../inventory/stock-state.js';
import { EXCEPTION_DTO_SQL, toExceptionDto, type ExceptionDtoRow } from '../tasks/exception.repository.js';
import { TASK_DTO_SQL, toTaskDto, type TaskDtoRow } from '../tasks/task.repository.js';

/**
 * Inbound read models (manager). Commands call `inboundOrderSummary` inside their transaction;
 * routes run everything in one read-only snapshot. Nothing here writes.
 */
type Queryable = Pick<EntityManager, 'query'>;
type ListQuery = z.infer<typeof inboundOrderListQuerySchema>;

const SUMMARY_SQL = `
  SELECT io.id, io.code, io.expected_date, io.receiving_location_id, l.code AS receiving_location_code,
         io.closed_at, io.created_at, io.version,
         count(il.id)::int AS line_count,
         coalesce(sum(il.expected), 0) AS expected,
         coalesce(sum(il.received), 0) AS received,
         coalesce(sum(il.closed_short), 0) AS closed_short,
         (SELECT count(*)::int FROM wms.exceptions e WHERE e.inbound_order_id = io.id AND e.status = 'OPEN') AS open_exceptions
    FROM wms.inbound_orders io
    JOIN wms.locations l ON l.id = io.receiving_location_id
    LEFT JOIN wms.inbound_lines il ON il.inbound_order_id = io.id`;

interface SummaryRow {
  id: string;
  code: string;
  expected_date: string;
  receiving_location_id: string;
  receiving_location_code: string;
  closed_at: Date | null;
  created_at: Date;
  version: number;
  line_count: number;
  expected: string | number;
  received: string | number;
  closed_short: string | number;
  open_exceptions: number;
}

function statusOf(closed: boolean, received: number, closedShort: number, remaining: number): InboundOrderStatus {
  if (closed) return 'CLOSED';
  if (remaining === 0) return 'RECEIVED';
  return received > 0 || closedShort > 0 ? 'RECEIVING' : 'EXPECTED';
}

function toSummary(row: SummaryRow): InboundOrderSummary {
  const expected = toSafeInteger(row.expected);
  const received = toSafeInteger(row.received);
  const closedShort = toSafeInteger(row.closed_short);
  const remaining = expected - received - closedShort;
  return {
    id: row.id,
    code: row.code,
    expectedDate: row.expected_date,
    receivingLocation: { id: row.receiving_location_id, code: row.receiving_location_code },
    status: statusOf(row.closed_at !== null, received, closedShort, remaining),
    lineCount: row.line_count,
    expected,
    received,
    closedShort,
    remaining,
    openExceptions: row.open_exceptions,
    createdAt: row.created_at.toISOString(),
    closedAt: row.closed_at ? row.closed_at.toISOString() : null,
    version: row.version,
  };
}

export async function inboundOrderSummary(db: Queryable, warehouseId: string, orderId: string): Promise<InboundOrderSummary> {
  const [row] = await db.query<SummaryRow[]>(`${SUMMARY_SQL} WHERE io.warehouse_id = $1 AND io.id = $2 GROUP BY io.id, l.code`, [
    warehouseId,
    orderId,
  ]);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Inbound expectation not found.');
  return toSummary(row);
}

export async function listInboundOrders(db: Queryable, warehouseId: string, query: ListQuery): Promise<InboundOrderList> {
  const filters = ['io.warehouse_id = $1'];
  const params: unknown[] = [warehouseId];
  if (query.state) filters.push(query.state === 'OPEN' ? 'io.closed_at IS NULL' : 'io.closed_at IS NOT NULL');
  if (query.q) {
    params.push(`%${query.q.toUpperCase().replace(/[\\%_]/g, '\\$&')}%`);
    filters.push(`io.code LIKE $${params.length}`);
  }
  const where = filters.join(' AND ');
  const [count] = await db.query<{ n: number }[]>(`SELECT count(*)::int AS n FROM wms.inbound_orders io WHERE ${where}`, params);
  const rows = await db.query<SummaryRow[]>(
    `${SUMMARY_SQL} WHERE ${where} GROUP BY io.id, l.code
      ORDER BY io.closed_at IS NOT NULL, io.expected_date, io.code
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  return { items: rows.map(toSummary), page: { limit: query.limit, offset: query.offset, total: count?.n ?? 0 } };
}

export async function inboundOrderDetail(db: Queryable, warehouseId: string, orderId: string): Promise<InboundOrderDetail> {
  const summary = await inboundOrderSummary(db, warehouseId, orderId);

  const lines = await db.query<
    {
      id: string;
      line_no: number;
      sku_id: string;
      sku_code: string;
      sku_name: string;
      batch_tracked: boolean;
      expiry_tracked: boolean;
      expected: number;
      received: number;
      closed_short: number;
      receipt_task_id: string;
    }[]
  >(
    `SELECT il.id, il.line_no, il.sku_id, s.code AS sku_code, s.name AS sku_name, s.batch_tracked, s.expiry_tracked,
            il.expected, il.received, il.closed_short, t.id AS receipt_task_id
       FROM wms.inbound_lines il
       JOIN wms.skus s ON s.id = il.sku_id
       JOIN wms.tasks t ON t.inbound_line_id = il.id AND t.type = 'RECEIPT'
      WHERE il.warehouse_id = $1 AND il.inbound_order_id = $2
      ORDER BY il.line_no`,
    [warehouseId, orderId],
  );
  const lineIds = lines.map((line) => line.id);

  const receipts = await db.query<
    { lot_id: string; line_id: string; sku_code: string; batch_code: string | null; expiry_date: string | null; received_at: Date; quantity: string }[]
  >(
    `SELECT lt.id AS lot_id, lt.inbound_line_id AS line_id, s.code AS sku_code, lt.batch_code, lt.expiry_date, lt.received_at,
            (SELECT coalesce(sum(m.quantity), 0) FROM wms.inventory_movements m WHERE m.lot_id = lt.id AND m.type = 'RECEIPT') AS quantity
       FROM wms.lots lt JOIN wms.skus s ON s.id = lt.sku_id
      WHERE lt.warehouse_id = $1 AND lt.inbound_line_id = ANY($2::uuid[])
      ORDER BY lt.received_at, lt.id`,
    [warehouseId, lineIds],
  );

  // Layers of this delivery: received on its lines, accepted as unexpected, or identified from it.
  const stock = await db.query<
    {
      balance_id: string;
      lot_id: string;
      sku_id: string;
      sku_code: string;
      batch_code: string | null;
      expiry_date: string | null;
      location_id: string;
      location_code: string;
      location_type: string;
      condition: StockCondition;
      quantity: number;
      claimed: string | number;
      unexpected: boolean;
    }[]
  >(
    `WITH layers AS (
       SELECT lt.id FROM wms.lots lt WHERE lt.warehouse_id = $1 AND lt.inbound_line_id = ANY($3::uuid[])
       UNION
       SELECT b.lot_id FROM wms.exceptions e JOIN wms.inventory_balances b ON b.id = e.balance_id
        WHERE e.warehouse_id = $1 AND e.inbound_order_id = $2
       UNION
       SELECT lt.id FROM wms.lots lt JOIN wms.exceptions e ON e.id = lt.provenance_exception_id
        WHERE e.warehouse_id = $1 AND e.inbound_order_id = $2
     )
     SELECT b.id AS balance_id, b.lot_id, lt.sku_id, s.code AS sku_code, lt.batch_code, lt.expiry_date,
            b.location_id, l.code AS location_code, l.type AS location_type, b.condition, b.quantity,
            (SELECT coalesce(sum(${REMAINING_SQL}), 0) FROM wms.tasks t
              WHERE t.source_balance_id = b.id AND t.type <> 'PICK' AND t.status IN ${CLAIMING_STATUSES_SQL}) AS claimed,
            lt.inbound_line_id IS NULL AS unexpected
       FROM wms.inventory_balances b
       JOIN layers ON layers.id = b.lot_id
       JOIN wms.lots lt ON lt.id = b.lot_id
       JOIN wms.skus s ON s.id = lt.sku_id
       JOIN wms.locations l ON l.id = b.location_id
      WHERE b.quantity > 0
      ORDER BY s.code, lt.received_at, l.code, b.condition, b.id`,
    [warehouseId, orderId, lineIds],
  );
  const lotIds = [...new Set(stock.map((row) => row.lot_id).concat(receipts.map((row) => row.lot_id)))];

  const tasks = await db.query<TaskDtoRow[]>(
    `${TASK_DTO_SQL} AND (t.inbound_line_id = ANY($2::uuid[]) OR t.lot_id = ANY($3::uuid[]))
      ORDER BY t.created_at, t.id`,
    [warehouseId, lineIds, lotIds],
  );
  const exceptions = await db.query<ExceptionDtoRow[]>(
    `${EXCEPTION_DTO_SQL} AND e.inbound_order_id = $2 ORDER BY e.status, e.created_at DESC, e.id`,
    [warehouseId, orderId],
  );

  return {
    ...summary,
    lines: lines.map((line) => ({
      id: line.id,
      lineNo: line.line_no,
      sku: { id: line.sku_id, code: line.sku_code, name: line.sku_name, batchTracked: line.batch_tracked, expiryTracked: line.expiry_tracked },
      expected: line.expected,
      received: line.received,
      closedShort: line.closed_short,
      remaining: line.expected - line.received - line.closed_short,
      receiptTaskId: line.receipt_task_id,
    })),
    receipts: receipts.map((row) => ({
      lotId: row.lot_id,
      lineId: row.line_id,
      skuCode: row.sku_code,
      batchCode: row.batch_code,
      expiryDate: row.expiry_date,
      receivedAt: row.received_at.toISOString(),
      quantity: toSafeInteger(row.quantity),
    })),
    stock: stock.map((row) => ({
      balanceId: row.balance_id,
      lotId: row.lot_id,
      skuId: row.sku_id,
      skuCode: row.sku_code,
      batchCode: row.batch_code,
      expiryDate: row.expiry_date,
      locationId: row.location_id,
      locationCode: row.location_code,
      locationType: row.location_type,
      condition: row.condition,
      quantity: row.quantity,
      claimed: toSafeInteger(row.claimed),
      unexpected: row.unexpected,
    })),
    tasks: tasks.map(toTaskDto),
    exceptions: exceptions.map(toExceptionDto),
  };
}

/**
 * Directed putaway support: every active STORAGE location evaluated against the same placement
 * rules a new putaway task must pass (NEW_CLAIM), so the manager sees valid destinations and the
 * reason each other one would be refused. Read-only; the command re-checks under the lock.
 */
export async function putawayDestinations(
  db: EntityManager,
  warehouseId: string,
  businessDate: string,
  balanceId: string,
  quantity: number,
): Promise<PutawayDestination[]> {
  const source = await findBalanceState(db, warehouseId, balanceId, businessDate);
  if (!source) throw new AppError(404, 'NOT_FOUND', 'Balance not found.');
  const locations = await db.query<{ id: string; code: string; zone_code: string; unit_capacity: number | null }[]>(
    `SELECT l.id, l.code, z.code AS zone_code, l.unit_capacity FROM wms.locations l JOIN wms.zones z ON z.id = l.zone_id
      WHERE l.warehouse_id = $1 AND l.type = 'STORAGE' AND l.active
      ORDER BY l.code LIMIT 200`,
    [warehouseId],
  );
  const results: PutawayDestination[] = [];
  for (const location of locations) {
    let refusal: PutawayDestination['refusal'] = null;
    try {
      await assertPlacement({ manager: db, warehouse: { id: warehouseId } }, { locationId: location.id, skuId: source.skuId, quantity, mode: 'NEW_CLAIM' });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      refusal = { code: error.code, message: error.message };
    }
    const load = await locationLoad(db, warehouseId, location.id);
    results.push({
      locationId: location.id,
      locationCode: location.code,
      zoneCode: location.zone_code,
      accepted: refusal === null,
      refusal,
      effectiveUnits: toSafeInteger(load.effectiveUnits),
      unitCapacity: location.unit_capacity,
    });
  }
  return results.sort((a, b) => Number(b.accepted) - Number(a.accepted) || a.locationCode.localeCompare(b.locationCode));
}
