import type { StockCondition, Task, TaskStatus, TaskType } from '@wms/contracts';
import type { EntityManager } from 'typeorm';
import { toSafeInteger } from '../../db/numbers.js';
import { AppError } from '../../plugins/errors.js';
import type { CommandContext } from '../operations/run-command.js';
import { assertQualified } from '../auto-assignment/qualifications.js';

/**
 * Task rows and their DTO (ARCHITECTURE §3, D-021). A task's claim is derived from its remaining
 * quantity while OPEN, IN_PROGRESS or EXCEPTION (INV-CORE `stock-state.ts`), so every write here is
 * a plain status/counter update under the warehouse lock. Every read is scoped to one warehouse: a
 * foreign id reads as missing.
 */
type Queryable = Pick<EntityManager, 'query'>;

export interface TaskRecord {
  id: string;
  type: TaskType;
  status: TaskStatus;
  assigneeUserId: string | null;
  skuId: string | null;
  lotId: string | null;
  sourceBalanceId: string | null;
  destinationLocationId: string | null;
  inboundLineId: string | null;
  planned: number;
  confirmed: number;
  closedShort: number;
  startedAt: Date | null;
  version: number;
}

interface TaskRecordRow {
  id: string;
  type: TaskType;
  status: TaskStatus;
  assignee_user_id: string | null;
  sku_id: string | null;
  lot_id: string | null;
  source_balance_id: string | null;
  destination_location_id: string | null;
  inbound_line_id: string | null;
  planned: number;
  confirmed: number;
  closed_short: number;
  started_at: Date | null;
  version: number;
}

export const remainingOf = (task: Pick<TaskRecord, 'planned' | 'confirmed' | 'closedShort'>): number =>
  task.planned - task.confirmed - task.closedShort;

export async function findTask(db: Queryable, warehouseId: string, taskId: string): Promise<TaskRecord | undefined> {
  const [row] = await db.query<TaskRecordRow[]>(
    `SELECT id, type, status, assignee_user_id, sku_id, lot_id, source_balance_id, destination_location_id,
            inbound_line_id, planned, confirmed, closed_short, started_at, version
       FROM wms.tasks WHERE warehouse_id = $1 AND id = $2`,
    [warehouseId, taskId],
  );
  if (!row) return undefined;
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    assigneeUserId: row.assignee_user_id,
    skuId: row.sku_id,
    lotId: row.lot_id,
    sourceBalanceId: row.source_balance_id,
    destinationLocationId: row.destination_location_id,
    inboundLineId: row.inbound_line_id,
    planned: row.planned,
    confirmed: row.confirmed,
    closedShort: row.closed_short,
    startedAt: row.started_at,
    version: row.version,
  };
}

export async function requireTask(ctx: Pick<CommandContext, 'manager' | 'warehouse'>, taskId: string): Promise<TaskRecord> {
  const task = await findTask(ctx.manager, ctx.warehouse.id, taskId);
  if (!task) throw new AppError(404, 'NOT_FOUND', 'Task not found.');
  return task;
}

/** Physical execution only by the current assignee; a manager is no exception (BP-18, BP-20). */
export function requireAssignee(ctx: Pick<CommandContext, 'actor'>, task: TaskRecord): void {
  if (task.assigneeUserId !== ctx.actor.userId) {
    throw new AppError(403, 'FORBIDDEN', 'This task is not assigned to you.');
  }
}

/** The active member (any role) a task may be assigned to, or 400. */
export async function requireAssignableUser(ctx: Pick<CommandContext, 'manager' | 'warehouse'>, userId: string): Promise<void> {
  const [row] = await ctx.manager.query<{ id: string }[]>(
    `SELECT u.id FROM wms.warehouse_memberships m JOIN wms.users u ON u.id = m.user_id
      WHERE m.warehouse_id = $1 AND m.user_id = $2 AND m.active AND u.active`,
    [ctx.warehouse.id, userId],
  );
  if (!row) {
    throw new AppError(400, 'VALIDATION_FAILED', 'The assignee is not an active member of this warehouse.', [
      { path: 'assigneeUserId', message: 'Choose an active member of this warehouse.' },
    ]);
  }
}

/** Adds `quantity` to the confirmed counter; the task completes when nothing remains. */
export async function recordProgress(ctx: Pick<CommandContext, 'manager' | 'warehouse' | 'now'>, task: TaskRecord, quantity: number): Promise<TaskRecord> {
  const confirmed = task.confirmed + quantity;
  const status: TaskStatus = task.planned - confirmed - task.closedShort === 0 ? 'COMPLETED' : task.status;
  await ctx.manager.query(
    `UPDATE wms.tasks SET confirmed = $3, status = $4, version = version + 1, updated_at = $5
      WHERE warehouse_id = $1 AND id = $2`,
    [ctx.warehouse.id, task.id, confirmed, status, ctx.now],
  );
  return { ...task, confirmed, status, version: task.version + 1 };
}

/** Snapshot recorded in audit events for task changes. */
export const taskAuditState = (task: TaskRecord) => ({
  status: task.status,
  assigneeUserId: task.assigneeUserId,
  planned: task.planned,
  confirmed: task.confirmed,
  closedShort: task.closedShort,
  remaining: remainingOf(task),
});

// ---------------------------------------------------------------- DTO

/** Task DTO query; `$1` = warehouse id. QC and putaway tasks reach their inbound line through the lot. */
export const TASK_DTO_SQL = `
  SELECT t.id, t.type, t.status, t.assignee_user_id, au.display_name AS assignee_name,
         oo.id AS outbound_order_id,oo.code AS outbound_order_code,oo.lifecycle AS outbound_lifecycle,oo.reserve_failed_reason AS outbound_hold,EXISTS(SELECT FROM wms.exceptions ack WHERE ack.task_id=t.id AND ack.status='OPEN' AND ack.observed->>'stopAcknowledgedBy'=t.assignee_user_id::text) AS stop_acknowledged,pkg.code AS package_code,pkg.status AS package_status,t.recovery_purpose,t.recovery_condition,
         t.replenishment_policy_id, t.replenishment_trigger, t.replenishment_basis,
         t.sku_id, s.code AS sku_code, s.name AS sku_name, s.batch_tracked, s.expiry_tracked,
         t.lot_id, lt.batch_code, lt.expiry_date,
         t.source_balance_id, sb.location_id AS source_location_id, sl.code AS source_location_code,
         sb.condition AS source_condition, sb.quantity AS source_quantity,
         t.destination_location_id, dl.code AS destination_location_code,
         il.id AS line_id, il.inbound_order_id, io.code AS inbound_order_code,
         il.expected AS line_expected, il.received AS line_received, il.closed_short AS line_closed_short,
         t.planned, t.confirmed, t.closed_short, t.started_at, t.created_at, t.updated_at, t.version,
         ex.id AS exception_id, ex.observed ->> 'note' AS exception_note, ex.created_at AS exception_created_at
    FROM wms.tasks t
    LEFT JOIN wms.orders oo ON oo.id=t.order_id
    LEFT JOIN wms.packages pkg ON pkg.order_id=t.order_id
    LEFT JOIN wms.users au ON au.id = t.assignee_user_id
    LEFT JOIN wms.skus s ON s.id = t.sku_id
    LEFT JOIN wms.lots lt ON lt.id = t.lot_id
    LEFT JOIN wms.inventory_balances sb ON sb.id = t.source_balance_id
    LEFT JOIN wms.locations sl ON sl.id = sb.location_id
    LEFT JOIN wms.locations dl ON dl.id = t.destination_location_id
    LEFT JOIN wms.inbound_lines il ON il.id = coalesce(t.inbound_line_id, lt.inbound_line_id)
    LEFT JOIN wms.inbound_orders io ON io.id = il.inbound_order_id
    LEFT JOIN LATERAL (
      SELECT e.id, e.observed, e.created_at FROM wms.exceptions e
       WHERE e.task_id = t.id AND e.status = 'OPEN' AND e.type = 'TASK_DISCREPANCY'
       ORDER BY e.created_at DESC, e.id DESC LIMIT 1
    ) ex ON true
   WHERE t.warehouse_id = $1`;

export interface TaskDtoRow {
  outbound_lifecycle: string; outbound_hold: string|null; stop_acknowledged: boolean; outbound_order_id: string|null; outbound_order_code: string|null; package_code: string|null; package_status: string|null; recovery_purpose: string|null; recovery_condition: string|null;
  replenishment_policy_id: string | null; replenishment_trigger: 'MIN_MAX' | 'DEMAND' | 'MIN_MAX_AND_DEMAND' | null; replenishment_basis: Record<string, unknown> | null;
  id: string;
  type: TaskType;
  status: TaskStatus;
  assignee_user_id: string | null;
  assignee_name: string | null;
  sku_id: string | null;
  sku_code: string | null;
  sku_name: string | null;
  batch_tracked: boolean | null;
  expiry_tracked: boolean | null;
  lot_id: string | null;
  batch_code: string | null;
  expiry_date: string | null;
  source_balance_id: string | null;
  source_location_id: string | null;
  source_location_code: string | null;
  source_condition: StockCondition | null;
  source_quantity: number | null;
  destination_location_id: string | null;
  destination_location_code: string | null;
  line_id: string | null;
  inbound_order_id: string | null;
  inbound_order_code: string | null;
  line_expected: number | null;
  line_received: number | null;
  line_closed_short: number | null;
  planned: number;
  confirmed: number;
  closed_short: number;
  started_at: Date | null;
  created_at: Date;
  updated_at: Date;
  version: number;
  exception_id: string | null;
  exception_note: string | null;
  exception_created_at: Date | null;
}

export function toTaskDto(row: TaskDtoRow): Task {
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    assignee: row.assignee_user_id ? { userId: row.assignee_user_id, displayName: row.assignee_name ?? '' } : null,
    sku: row.sku_id
      ? {
          id: row.sku_id,
          code: row.sku_code ?? '',
          name: row.sku_name ?? '',
          batchTracked: row.batch_tracked ?? false,
          expiryTracked: row.expiry_tracked ?? false,
        }
      : null,
    lot: row.lot_id ? { id: row.lot_id, batchCode: row.batch_code, expiryDate: row.expiry_date } : null,
    source:
      row.source_balance_id && row.source_location_id
        ? {
            balanceId: row.source_balance_id,
            locationId: row.source_location_id,
            locationCode: row.source_location_code ?? '',
            condition: row.source_condition ?? 'PENDING_QC',
            quantity: toSafeInteger(row.source_quantity),
          }
        : null,
    destination: row.destination_location_id
      ? { locationId: row.destination_location_id, locationCode: row.destination_location_code ?? '' }
      : null,
    inbound:
      row.line_id && row.inbound_order_id
        ? {
            orderId: row.inbound_order_id,
            orderCode: row.inbound_order_code ?? '',
            lineId: row.line_id,
            expected: row.line_expected ?? 0,
            received: row.line_received ?? 0,
            closedShort: row.line_closed_short ?? 0,
          }
        : null,
    replenishment: row.replenishment_policy_id && row.replenishment_trigger
      ? { policyId: row.replenishment_policy_id, trigger: row.replenishment_trigger, basis: row.replenishment_basis ?? {} }
      : null,
    outbound: row.outbound_order_id ? { orderId: row.outbound_order_id, orderCode: row.outbound_order_code!, packageCode: row.package_code, packageStatus: row.package_status, recoveryPurpose: row.recovery_purpose, recoveryCondition: row.recovery_condition, lifecycle: row.outbound_lifecycle, holdReason: row.outbound_hold, stopAcknowledged: row.stop_acknowledged } : null,
    planned: row.planned,
    confirmed: row.confirmed,
    closedShort: row.closed_short,
    remaining: row.planned - row.confirmed - row.closed_short,
    startedAt: row.started_at ? row.started_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    openException:
      row.exception_id && row.exception_created_at
        ? { id: row.exception_id, note: row.exception_note, createdAt: row.exception_created_at.toISOString() }
        : null,
    version: row.version,
  };
}

export async function findTaskDto(db: Queryable, warehouseId: string, taskId: string): Promise<Task | undefined> {
  const [row] = await db.query<TaskDtoRow[]>(`${TASK_DTO_SQL} AND t.id = $2`, [warehouseId, taskId]);
  return row ? toTaskDto(row) : undefined;
}

export async function requireTaskDto(db: Queryable, warehouseId: string, taskId: string): Promise<Task> {
  const task = await findTaskDto(db, warehouseId, taskId);
  if (!task) throw new Error(`Task ${taskId} vanished inside its own command.`);
  return task;
}

/** Inserts a task row (OPEN, optionally assigned) and returns its id. Callers validate first. */
export async function insertTask(
  ctx: Pick<CommandContext, 'manager' | 'warehouse' | 'now'>,
  task: {
    type: TaskType;
    planned: number;
    assigneeUserId: string | null;
    skuId: string;
    lotId?: string | null;
    sourceBalanceId?: string | null;
    destinationLocationId?: string | null;
    inboundLineId?: string | null;
  },
): Promise<string> {
  const [row] = await ctx.manager.query<{ id: string }[]>(
    `INSERT INTO wms.tasks (warehouse_id, type, status, assignee_user_id, sku_id, lot_id, source_balance_id,
                            destination_location_id, inbound_line_id, planned, created_at, updated_at)
     VALUES ($1, $2, 'OPEN', $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING id`,
    [
      ctx.warehouse.id,
      task.type,
      task.assigneeUserId,
      task.skuId,
      task.lotId ?? null,
      task.sourceBalanceId ?? null,
      task.destinationLocationId ?? null,
      task.inboundLineId ?? null,
      task.planned,
      ctx.now,
    ],
  );
  if (!row) throw new Error('Task insert returned no row.');
  // An assignee chosen at creation must meet the new task's requirements (WF-03).
  if (task.assigneeUserId) await assertQualified(ctx, row.id, task.assigneeUserId);
  return row.id;
}
