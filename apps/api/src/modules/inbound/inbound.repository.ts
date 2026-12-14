import type { EntityManager } from 'typeorm';
import { AppError } from '../../plugins/errors.js';
import type { CommandContext } from '../operations/run-command.js';

/**
 * Inbound expectation rows (D-036). Line counters: received grows only by confirmed receipts of
 * the line's receipt task; closed_short only when an unreceived remainder is closed. Both never
 * decrease (trigger) and received + closed_short ≤ expected (CHECK).
 */
type Queryable = Pick<EntityManager, 'query'>;

export interface InboundOrderRecord {
  id: string;
  code: string;
  receivingLocationId: string;
  closedAt: Date | null;
  version: number;
}

export interface InboundLineRecord {
  id: string;
  inboundOrderId: string;
  lineNo: number;
  skuId: string;
  expected: number;
  received: number;
  closedShort: number;
  receiptTaskId: string;
}

export async function findInboundOrder(db: Queryable, warehouseId: string, orderId: string): Promise<InboundOrderRecord | undefined> {
  const [row] = await db.query<{ id: string; code: string; receiving_location_id: string; closed_at: Date | null; version: number }[]>(
    `SELECT id, code, receiving_location_id, closed_at, version FROM wms.inbound_orders WHERE warehouse_id = $1 AND id = $2`,
    [warehouseId, orderId],
  );
  return row
    ? { id: row.id, code: row.code, receivingLocationId: row.receiving_location_id, closedAt: row.closed_at, version: row.version }
    : undefined;
}

export async function requireInboundOrder(ctx: Pick<CommandContext, 'manager' | 'warehouse'>, orderId: string): Promise<InboundOrderRecord> {
  const order = await findInboundOrder(ctx.manager, ctx.warehouse.id, orderId);
  if (!order) throw new AppError(404, 'NOT_FOUND', 'Inbound expectation not found.');
  return order;
}

export async function findInboundLines(db: Queryable, warehouseId: string, orderId: string): Promise<InboundLineRecord[]> {
  const rows = await db.query<
    {
      id: string;
      inbound_order_id: string;
      line_no: number;
      sku_id: string;
      expected: number;
      received: number;
      closed_short: number;
      receipt_task_id: string;
    }[]
  >(
    `SELECT il.id, il.inbound_order_id, il.line_no, il.sku_id, il.expected, il.received, il.closed_short, t.id AS receipt_task_id
       FROM wms.inbound_lines il
       JOIN wms.tasks t ON t.inbound_line_id = il.id AND t.type = 'RECEIPT'
      WHERE il.warehouse_id = $1 AND il.inbound_order_id = $2
      ORDER BY il.line_no`,
    [warehouseId, orderId],
  );
  return rows.map((row) => ({
    id: row.id,
    inboundOrderId: row.inbound_order_id,
    lineNo: row.line_no,
    skuId: row.sku_id,
    expected: row.expected,
    received: row.received,
    closedShort: row.closed_short,
    receiptTaskId: row.receipt_task_id,
  }));
}

/** The line a receipt task works on, with its order. */
export async function requireReceiptLine(
  ctx: Pick<CommandContext, 'manager' | 'warehouse'>,
  lineId: string,
): Promise<{ line: InboundLineRecord; order: InboundOrderRecord }> {
  const [row] = await ctx.manager.query<{ inbound_order_id: string }[]>(
    `SELECT inbound_order_id FROM wms.inbound_lines WHERE warehouse_id = $1 AND id = $2`,
    [ctx.warehouse.id, lineId],
  );
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Inbound line not found.');
  const order = await requireInboundOrder(ctx, row.inbound_order_id);
  const line = (await findInboundLines(ctx.manager, ctx.warehouse.id, order.id)).find((candidate) => candidate.id === lineId);
  if (!line) throw new Error(`Inbound line ${lineId} has no receipt task.`);
  return { line, order };
}

export async function addLineReceived(ctx: Pick<CommandContext, 'manager' | 'warehouse' | 'now'>, lineId: string, quantity: number): Promise<void> {
  await ctx.manager.query(
    `UPDATE wms.inbound_lines SET received = received + $3, version = version + 1, updated_at = $4 WHERE warehouse_id = $1 AND id = $2`,
    [ctx.warehouse.id, lineId, quantity, ctx.now],
  );
}

export async function closeLineRemainder(ctx: Pick<CommandContext, 'manager' | 'warehouse' | 'now'>, lineId: string, quantity: number): Promise<void> {
  await ctx.manager.query(
    `UPDATE wms.inbound_lines SET closed_short = closed_short + $3, version = version + 1, updated_at = $4 WHERE warehouse_id = $1 AND id = $2`,
    [ctx.warehouse.id, lineId, quantity, ctx.now],
  );
}

/** The inbound order a task belongs to: its receipt line, or the line of the layer it moves. */
export async function inboundOrderIdOfTask(
  ctx: Pick<CommandContext, 'manager' | 'warehouse'>,
  task: { inboundLineId: string | null; lotId: string | null },
): Promise<string | null> {
  const [row] = await ctx.manager.query<{ inbound_order_id: string }[]>(
    `SELECT il.inbound_order_id FROM wms.inbound_lines il
      WHERE il.warehouse_id = $1
        AND il.id = coalesce($2::uuid, (SELECT lt.inbound_line_id FROM wms.lots lt WHERE lt.id = $3::uuid))`,
    [ctx.warehouse.id, task.inboundLineId, task.lotId],
  );
  return row?.inbound_order_id ?? null;
}
