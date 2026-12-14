import type { StockCondition, TaskStatus, TaskType, WarehouseException } from '@wms/contracts';
import type { EntityManager } from 'typeorm';
import { AppError } from '../../plugins/errors.js';
import type { CommandContext } from '../operations/run-command.js';

/**
 * Exception rows (INV-CORE table; INBOUND labels TASK_DISCREPANCY, UNEXPECTED_GOODS and
 * UNIDENTIFIED_GOODS). An exception is an explicit, audited record of a physical discrepancy;
 * unidentified goods are quantity-bearing custody on it (BP-14). Status OPEN → RESOLVED only.
 */
type Queryable = Pick<EntityManager, 'query'>;

export interface ExceptionRecord {
  id: string;
  type: string;
  status: 'OPEN' | 'RESOLVED';
  taskId: string | null;
  balanceId: string | null;
  locationId: string | null;
  inboundOrderId: string | null;
  unidentifiedQuantity: number | null;
  unidentifiedRemaining: number | null;
  version: number;
}

export async function findException(db: Queryable, warehouseId: string, exceptionId: string): Promise<ExceptionRecord | undefined> {
  const [row] = await db.query<
    {
      id: string;
      type: string;
      status: 'OPEN' | 'RESOLVED';
      task_id: string | null;
      balance_id: string | null;
      location_id: string | null;
      inbound_order_id: string | null;
      unidentified_quantity: number | null;
      unidentified_remaining: number | null;
      version: number;
    }[]
  >(
    `SELECT id, type, status, task_id, balance_id, location_id, inbound_order_id, unidentified_quantity,
            unidentified_remaining, version
       FROM wms.exceptions WHERE warehouse_id = $1 AND id = $2`,
    [warehouseId, exceptionId],
  );
  if (!row) return undefined;
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    taskId: row.task_id,
    balanceId: row.balance_id,
    locationId: row.location_id,
    inboundOrderId: row.inbound_order_id,
    unidentifiedQuantity: row.unidentified_quantity,
    unidentifiedRemaining: row.unidentified_remaining,
    version: row.version,
  };
}

export async function requireException(ctx: Pick<CommandContext, 'manager' | 'warehouse'>, exceptionId: string): Promise<ExceptionRecord> {
  const exception = await findException(ctx.manager, ctx.warehouse.id, exceptionId);
  if (!exception) throw new AppError(404, 'NOT_FOUND', 'Exception not found.');
  return exception;
}

export interface NewException {
  type: string;
  taskId?: string | null;
  balanceId?: string | null;
  locationId?: string | null;
  inboundOrderId?: string | null;
  observed: Record<string, unknown>;
  unidentifiedQuantity?: number | null;
  arrivalAt?: Date | null;
}

/** Inserts an OPEN exception and audits its creation. */
export async function createException(ctx: Pick<CommandContext, 'manager' | 'warehouse' | 'now' | 'audit'>, input: NewException): Promise<string> {
  const [row] = await ctx.manager.query<{ id: string }[]>(
    `INSERT INTO wms.exceptions (warehouse_id, type, task_id, balance_id, location_id, inbound_order_id, observed,
                                 unidentified_quantity, arrival_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $10) RETURNING id`,
    [
      ctx.warehouse.id,
      input.type,
      input.taskId ?? null,
      input.balanceId ?? null,
      input.locationId ?? null,
      input.inboundOrderId ?? null,
      JSON.stringify(input.observed),
      input.unidentifiedQuantity ?? null,
      input.arrivalAt ?? null,
      ctx.now,
    ],
  );
  if (!row) throw new Error('Exception insert returned no row.');
  await ctx.audit({
    entityType: 'exception',
    entityId: row.id,
    action: 'exception.create',
    after: {
      type: input.type,
      taskId: input.taskId ?? null,
      balanceId: input.balanceId ?? null,
      locationId: input.locationId ?? null,
      inboundOrderId: input.inboundOrderId ?? null,
      unidentifiedQuantity: input.unidentifiedQuantity ?? null,
      observed: input.observed,
    },
  });
  return row.id;
}

/**
 * Marks an OPEN exception RESOLVED by the actor, with the resolution recorded and audited. Callers
 * hold the warehouse lock, so the status read here cannot change before the update (TypeORM returns
 * [rows, count] for UPDATE … RETURNING, so the row is checked first instead).
 */
export async function resolveException(
  ctx: Pick<CommandContext, 'manager' | 'warehouse' | 'now' | 'actor' | 'audit'>,
  exceptionId: string,
  resolution: Record<string, unknown>,
): Promise<void> {
  const exception = await requireException(ctx, exceptionId);
  if (exception.status !== 'OPEN') throw new AppError(409, 'INVALID_TRANSITION', 'The exception is already resolved.');
  await ctx.manager.query(
    `UPDATE wms.exceptions
        SET status = 'RESOLVED', resolution = $3::jsonb, resolved_by_user_id = $4, resolved_at = $5,
            version = version + 1, updated_at = $5
      WHERE warehouse_id = $1 AND id = $2`,
    [ctx.warehouse.id, exceptionId, JSON.stringify(resolution), ctx.actor.userId, ctx.now],
  );
  await ctx.audit({ entityType: 'exception', entityId: exceptionId, action: 'exception.resolve', before: { status: 'OPEN' }, after: { status: 'RESOLVED', ...resolution } });
}

/** Resolves every open discrepancy of a task (when its remainder is closed or the task is stopped). */
export async function resolveTaskDiscrepancies(
  ctx: Pick<CommandContext, 'manager' | 'warehouse' | 'now' | 'actor' | 'audit'>,
  taskId: string,
  resolution: Record<string, unknown>,
): Promise<number> {
  const open = await ctx.manager.query<{ id: string }[]>(
    `SELECT id FROM wms.exceptions WHERE warehouse_id = $1 AND task_id = $2 AND status = 'OPEN' AND type = 'TASK_DISCREPANCY'
      ORDER BY created_at, id`,
    [ctx.warehouse.id, taskId],
  );
  for (const { id } of open) await resolveException(ctx, id, resolution);
  return open.length;
}

// ---------------------------------------------------------------- DTO

/** Exception DTO query; `$1` = warehouse id. */
export const EXCEPTION_DTO_SQL = `
  SELECT e.id, e.type, e.status, e.task_id, t.type AS task_type, t.status AS task_status,
         e.order_id AS outbound_order_id,oo.code AS outbound_order_code,e.inbound_order_id, io.code AS inbound_order_code, e.location_id, l.code AS location_code,
         e.balance_id, bs.code AS balance_sku_code, b.condition AS balance_condition, b.quantity AS balance_quantity,
         bl.code AS balance_location_code,
         e.observed, e.unidentified_quantity, e.unidentified_identified, e.unidentified_removed, e.unidentified_remaining,
         e.arrival_at, e.resolution, e.resolved_by_user_id, ru.display_name AS resolved_by_name, e.resolved_at,
         e.created_at, e.version
    FROM wms.exceptions e
    LEFT JOIN wms.orders oo ON oo.id=e.order_id
    LEFT JOIN wms.tasks t ON t.id = e.task_id
    LEFT JOIN wms.inbound_orders io ON io.id = e.inbound_order_id
    LEFT JOIN wms.locations l ON l.id = e.location_id
    LEFT JOIN wms.inventory_balances b ON b.id = e.balance_id
    LEFT JOIN wms.lots blt ON blt.id = b.lot_id
    LEFT JOIN wms.skus bs ON bs.id = blt.sku_id
    LEFT JOIN wms.locations bl ON bl.id = b.location_id
    LEFT JOIN wms.users ru ON ru.id = e.resolved_by_user_id
   WHERE e.warehouse_id = $1`;

export interface ExceptionDtoRow {
  outbound_order_id: string|null; outbound_order_code: string|null;
  id: string;
  type: string;
  status: 'OPEN' | 'RESOLVED';
  task_id: string | null;
  task_type: TaskType | null;
  task_status: TaskStatus | null;
  inbound_order_id: string | null;
  inbound_order_code: string | null;
  location_id: string | null;
  location_code: string | null;
  balance_id: string | null;
  balance_sku_code: string | null;
  balance_condition: StockCondition | null;
  balance_quantity: number | null;
  balance_location_code: string | null;
  observed: Record<string, unknown> | null;
  unidentified_quantity: number | null;
  unidentified_identified: number;
  unidentified_removed: number;
  unidentified_remaining: number | null;
  arrival_at: Date | null;
  resolution: Record<string, unknown> | null;
  resolved_by_user_id: string | null;
  resolved_by_name: string | null;
  resolved_at: Date | null;
  created_at: Date;
  version: number;
}

export function toExceptionDto(row: ExceptionDtoRow): WarehouseException {
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    task: row.task_id && row.task_type && row.task_status ? { id: row.task_id, type: row.task_type, status: row.task_status } : null,
    outboundOrder: row.outbound_order_id ? {id:row.outbound_order_id,code:row.outbound_order_code!} : null,
    inboundOrder: row.inbound_order_id ? { id: row.inbound_order_id, code: row.inbound_order_code ?? '' } : null,
    location: row.location_id ? { id: row.location_id, code: row.location_code ?? '' } : null,
    balance:
      row.balance_id && row.balance_condition
        ? {
            id: row.balance_id,
            skuCode: row.balance_sku_code ?? '',
            condition: row.balance_condition,
            quantity: row.balance_quantity ?? 0,
            locationCode: row.balance_location_code ?? '',
          }
        : null,
    observed: row.observed,
    unidentified:
      row.unidentified_quantity === null
        ? null
        : {
            quantity: row.unidentified_quantity,
            identified: row.unidentified_identified,
            removed: row.unidentified_removed,
            remaining: row.unidentified_remaining ?? 0,
          },
    arrivalAt: row.arrival_at ? row.arrival_at.toISOString() : null,
    resolution: row.resolution,
    resolvedBy: row.resolved_by_user_id ? { userId: row.resolved_by_user_id, displayName: row.resolved_by_name ?? '' } : null,
    resolvedAt: row.resolved_at ? row.resolved_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
    version: row.version,
  };
}

export async function findExceptionDto(db: Queryable, warehouseId: string, exceptionId: string): Promise<WarehouseException | undefined> {
  const [row] = await db.query<ExceptionDtoRow[]>(`${EXCEPTION_DTO_SQL} AND e.id = $2`, [warehouseId, exceptionId]);
  return row ? toExceptionDto(row) : undefined;
}

export async function requireExceptionDto(db: Queryable, warehouseId: string, exceptionId: string): Promise<WarehouseException> {
  const exception = await findExceptionDto(db, warehouseId, exceptionId);
  if (!exception) throw new Error(`Exception ${exceptionId} vanished inside its own command.`);
  return exception;
}
