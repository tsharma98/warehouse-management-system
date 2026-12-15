import { configuredFaceMaximum, type FaceCapacity } from './replenishment.capacity.js';
import type { ConfirmReplenishmentRequest, IneligibilityReason } from '@wms/contracts';
import type { EntityManager } from 'typeorm';
import { AppError } from '../../plugins/errors.js';
import { assertBatchScan, assertLocationScan, assertSkuScan } from '../catalog/scan.js';
import { assertBackingWithinStock } from '../inventory/claims.js';
import { moveStock } from '../inventory/ledger.js';
import { assertPlacement } from '../inventory/placement.js';
import { CLAIMING_STATUSES_SQL, findBalanceState, REMAINING_SQL } from '../inventory/stock-state.js';
import type { CommandContext } from '../operations/run-command.js';
import { reserveOrderCommand } from '../orders/orders.service.js';
import type { ConfirmEffects, TaskConfirmHandler, TaskConfirmHandlers } from '../tasks/task.commands.js';
import { recordProgress, remainingOf, taskAuditState, type TaskRecord } from '../tasks/task.repository.js';
import { allocatableStock } from './replenishment.allocation.js';
import { autoPlan } from './replenishment.planner.js';
import { dedicatedSkuIds, listWaitingOrders, pickingStrategy } from './replenishment.repository.js';

type Queryable = Pick<EntityManager, 'query'>;

/**
 * Source states that stop normal replenishment work (D-035 policy 1 and the eligibility rules):
 * expired, frozen pending reconciliation, blocked or inactive location, or missing mandatory
 * tracking metadata. Moving such stock to a pick face would put ineligible units in front of
 * pickers, so it is refused rather than moved.
 */
const UNUSABLE_SOURCE: IneligibilityReason[] = ['EXPIRED', 'FROZEN', 'LOCATION_BLOCKED', 'LOCATION_INACTIVE', 'MISSING_METADATA'];

async function isReserveLocation(db: Queryable, warehouseId: string, locationId: string): Promise<boolean> {
  const [location] = await db.query<{ reserve: boolean }[]>(
    "SELECT type='STORAGE' AND NOT forward_pick AS reserve FROM wms.locations WHERE warehouse_id=$1 AND id=$2",
    [warehouseId, locationId],
  );
  return location?.reserve ?? false;
}

/** Recheck a replenishment source under the warehouse lock (start and confirmation). */
export async function requireReplenishmentSource(ctx: CommandContext, task: TaskRecord) {
  if (!task.sourceBalanceId || !task.lotId || !task.skuId) throw new Error(`Replenishment task ${task.id} has no source.`);
  const source = await findBalanceState(ctx.manager, ctx.warehouse.id, task.sourceBalanceId, ctx.businessDate);
  if (!source) throw new AppError(404, 'NOT_FOUND', 'Source balance not found.');
  if (source.condition !== 'ACCEPTED' || source.commitmentId !== null || source.lotId !== task.lotId || source.skuId !== task.skuId
    || source.locationType !== 'STORAGE') {
    throw new AppError(409, 'INVALID_TRANSITION', 'The source no longer matches the task.');
  }
  if (!(await isReserveLocation(ctx.manager, ctx.warehouse.id, source.locationId))) {
    throw new AppError(409, 'INVALID_TRANSITION', 'The source is no longer reserve storage. Reconcile the task before replenishing.');
  }
  const blocking = source.ineligibleReasons.filter((reason) => UNUSABLE_SOURCE.includes(reason));
  if (blocking.length > 0) {
    throw new AppError(409, 'INELIGIBLE_STOCK', `The reserve source cannot be replenished from now (${blocking.join(', ').toLowerCase()}). Report the problem to the manager.`, {
      reasons: blocking,
    });
  }
  if (source.reserved + source.claimed > source.quantity) {
    throw new AppError(409, 'INSUFFICIENT_STOCK', 'The source no longer supports its active claims.', { balanceId: source.id });
  }
  return source;
}

/**
 * Worker confirmation through `task.confirm` (the one physical-confirmation path), after the generic
 * checks (assignee, IN_PROGRESS, payload type). Scans first, with no write before a refusal (AT-17):
 * source location, SKU, batch and destination. The destination is revalidated in CONFIRM mode, so
 * the task's own claim converts into stock. A REPLENISHMENT movement keeps the layer and its age and
 * conserves physical stock (INV-02, INV-09). Partial quantities are allowed; the remainder stays
 * claimed until confirmed, reported as an exception and closed short, or cancelled before start.
 */
const confirmReplenishment: TaskConfirmHandler = async (ctx, task, request) => {
  const payload = request as ConfirmReplenishmentRequest;
  if (!task.destinationLocationId) throw new Error(`Replenishment task ${task.id} has no destination.`);
  const source = await requireReplenishmentSource(ctx, task);
  await assertLocationScan(ctx, source.locationId, payload.sourceLocationScan);
  await assertSkuScan(ctx, source.skuId, payload.skuScan);
  assertBatchScan(source.batchCode, payload.batchScan);
  await assertLocationScan(ctx, task.destinationLocationId, payload.destinationLocationScan);
  const remaining = remainingOf(task);
  if (payload.quantity > remaining) {
    throw new AppError(409, 'QUANTITY_EXCEEDS_REMAINING', `Only ${remaining} units remain on this task. Report a discrepancy if the plan was wrong.`, {
      remaining,
      requested: payload.quantity,
    });
  }
  await assertPlacement(ctx, { locationId: task.destinationLocationId, skuId: source.skuId, quantity: payload.quantity, mode: 'CONFIRM' });

  const { movement, destination } = await moveStock(ctx, {
    type: 'REPLENISHMENT',
    fromBalanceId: source.id,
    to: { locationId: task.destinationLocationId, condition: 'ACCEPTED', commitmentId: null },
    quantity: payload.quantity,
    taskId: task.id,
  });
  const after = await recordProgress(ctx, task, payload.quantity);
  await assertBackingWithinStock(ctx, source.id);
  await ctx.audit({
    entityType: 'task',
    entityId: task.id,
    action: 'task.confirm',
    before: taskAuditState(task),
    after: { ...taskAuditState(after), quantity: payload.quantity, movementId: movement.id, destinationBalanceId: destination.id },
  });
  return { movementIds: [movement.id], lotId: task.lotId } satisfies ConfirmEffects;
};

export const replenishmentConfirmHandlers: TaskConfirmHandlers = { REPLENISHMENT: confirmReplenishment };

/**
 * Called by `task.confirm` after every successful confirmation, inside the same transaction.
 * DEDICATED warehouses only, SKUs with an enabled policy only:
 * - REPLENISHMENT: stock arrived at a pick face. Orders held for pick-face stock of this SKU are
 *   reserved again, FIFO, when their whole demand now fits (dependent work released, D-053); then
 *   the SKU is planned again for any remaining demand (a reservation already does that itself).
 * - PICK from a pick face: room was freed, so demand that a previous cycle could not fit is planned.
 * Release (and so pick tasks) stays an explicit manager command (FR-008).
 */
export async function afterTaskConfirmation(ctx: CommandContext, task: TaskRecord): Promise<void> {
  if ((task.type !== 'REPLENISHMENT' && task.type !== 'PICK') || !task.skuId) return;
  if ((await pickingStrategy(ctx.manager, ctx.warehouse.id)) !== 'DEDICATED') return;
  if (!(await dedicatedSkuIds(ctx.manager, ctx.warehouse.id)).has(task.skuId)) return;
  if (task.type === 'REPLENISHMENT' && (await reserveWaitingOrders(ctx, task.skuId)).length > 0) return;
  await autoPlan(ctx, [task.skuId], task.type === 'REPLENISHMENT' ? 'REPLENISHMENT_CONFIRMED' : 'PICK_CONFIRMED');
}

const allocatableUnits = async (ctx: CommandContext, skuId: string) =>
  (await allocatableStock(ctx.manager, ctx.warehouse.id, skuId, ctx.businessDate)).reduce((sum, b) => sum + b.available, 0);

/** Whether every SKU of an order now has enough allocatable stock for a whole-order reservation. */
async function orderFits(ctx: CommandContext, lines: { skuId: string; quantity: number }[]): Promise<boolean> {
  const totals = new Map<string, number>();
  for (const line of lines) totals.set(line.skuId, (totals.get(line.skuId) ?? 0) + line.quantity);
  for (const [skuId, quantity] of totals) if ((await allocatableUnits(ctx, skuId)) < quantity) return false;
  return true;
}

/**
 * Completes held reservation requests once replenishment has made them possible: OPEN orders whose
 * last reservation was held, oldest first, strictly FIFO for the arriving SKU. The first waiting
 * order whose demand for this SKU is above the pick-face stock stops the queue, so a later, smaller
 * order never overtakes it. Two kinds of order are passed over instead, so they cannot block the
 * queue for good: one whose demand for the SKU is above every pick-face maximum together (it can
 * never fit; the plan flags it) and one held by another SKU. An order still short is left as it is
 * (no new hold record), so a partial arrival does not churn order versions. The reservation runs the
 * manager's own allocation command in this transaction; the audit marks it automatic.
 */
export async function reserveWaitingOrders(ctx: CommandContext, skuId: string): Promise<string[]> {
  const reserved: string[] = [];
  const faces = await ctx.manager.query<FaceCapacity[]>(
    `SELECT p.max_quantity,l.unit_capacity,l.max_weight_g::text,s.unit_weight_g
       FROM wms.replenishment_policies p JOIN wms.locations l ON l.id=p.location_id
       JOIN wms.skus s ON s.id=p.sku_id
      WHERE p.warehouse_id=$1 AND p.sku_id=$2 AND p.enabled AND l.forward_pick`,
    [ctx.warehouse.id, skuId],
  );
  const maximum = faces.reduce((sum, face) => sum + configuredFaceMaximum(face), 0);
  for (const order of await listWaitingOrders(ctx.manager, ctx.warehouse.id, skuId)) {
    const need = order.lines.filter((line) => line.skuId === skuId).reduce((sum, line) => sum + line.quantity, 0);
    if (need > maximum) continue;
    if (need > (await allocatableUnits(ctx, skuId))) break;
    if (!(await orderFits(ctx, order.lines))) continue;
    const response = await reserveOrderCommand.execute({ ...ctx, target: order.id }, { expectedVersion: order.version });
    await ctx.audit({
      entityType: 'order',
      entityId: order.id,
      action: 'order.reserve-after-replenishment',
      after: { automatic: true, outcome: response.outcome, skuId, previousHold: order.holdReason },
    });
    if (response.outcome === 'APPLIED') reserved.push(order.id);
  }
  return reserved;
}

/**
 * Executability of a REPLENISHMENT task for a generic assignment service (integration contract for
 * AUTO-01, see REPLENISHMENT_HANDOFF.md). Read-only. A task is executable when it is OPEN or
 * IN_PROGRESS with remaining work, its source is usable (not expired, frozen, blocked or inactive;
 * stock still covers the claims) and its destination is active and unblocked. Returns the reasons
 * when it is not, so an assigner can explain why it left the task unassigned.
 */
export async function replenishmentExecutability(db: Queryable, warehouseId: string, taskId: string, businessDate: string): Promise<{ executable: boolean; reasons: string[] }> {
  const [task] = await db.query<{ status: string; remaining: number; source_balance_id: string; destination_location_id: string; active: boolean; blocked: boolean }[]>(
    `SELECT t.status, ${REMAINING_SQL} AS remaining, t.source_balance_id, t.destination_location_id, l.active, l.blocked
       FROM wms.tasks t JOIN wms.locations l ON l.id = t.destination_location_id
      WHERE t.warehouse_id = $1 AND t.id = $2 AND t.type = 'REPLENISHMENT'`,
    [warehouseId, taskId],
  );
  if (!task) return { executable: false, reasons: ['NOT_A_REPLENISHMENT_TASK'] };
  const reasons: string[] = [];
  if (!['OPEN', 'IN_PROGRESS'].includes(task.status) || task.remaining <= 0) reasons.push(`TASK_${task.status}`);
  if (!task.active) reasons.push('DESTINATION_INACTIVE');
  if (task.blocked) reasons.push('DESTINATION_BLOCKED');
  const source = await findBalanceState(db, warehouseId, task.source_balance_id, businessDate);
  if (!source) reasons.push('SOURCE_MISSING');
  else {
    if (!(await isReserveLocation(db, warehouseId, source.locationId))) reasons.push('SOURCE_NOT_RESERVE');
    for (const reason of source.ineligibleReasons) if (UNUSABLE_SOURCE.includes(reason)) reasons.push(`SOURCE_${reason}`);
    if (!source.frozen && source.reserved + source.claimed > source.quantity) reasons.push('SOURCE_SHORT');
  }
  return { executable: reasons.length === 0, reasons };
}

const REASON_TEXT: Record<string, string> = {
  DESTINATION_INACTIVE: 'The pick face is inactive.',
  DESTINATION_BLOCKED: 'The pick face is blocked.',
  SOURCE_MISSING: 'The reserve source no longer exists.',
  SOURCE_NOT_RESERVE: 'The source is no longer reserve storage. Reconcile its outstanding work.',
  SOURCE_EXPIRED: 'The reserve stock has expired.',
  SOURCE_FROZEN: 'The reserve stock is frozen by an open exception.',
  SOURCE_LOCATION_BLOCKED: 'The reserve location is blocked.',
  SOURCE_LOCATION_INACTIVE: 'The reserve location is inactive.',
  SOURCE_MISSING_METADATA: 'The reserve stock lacks its batch or expiry.',
  SOURCE_SHORT: 'The reserve stock no longer covers its claims.',
};

/**
 * The same check in the shape of an executable-state provider of automatic assignment
 * (`codex/auto-assignment`, D-048): null when executable, otherwise a manager-readable reason.
 * Typed structurally so this branch does not depend on that one. Read-only.
 */
export async function replenishmentExecutionReason(ctx: { manager: Queryable; warehouse: { id: string }; businessDate: string }, task: { id: string }): Promise<string | null> {
  const { executable, reasons } = await replenishmentExecutability(ctx.manager, ctx.warehouse.id, task.id, ctx.businessDate);
  if (executable) return null;
  return reasons.map((reason) => REASON_TEXT[reason] ?? (reason.startsWith('TASK_') ? 'The task is no longer open work.' : reason)).join(' ');
}

/** Active replenishment work of the warehouse, for read models. */
export const ACTIVE_REPLENISHMENT_SQL = `t.type = 'REPLENISHMENT' AND t.status IN ${CLAIMING_STATUSES_SQL}`;
