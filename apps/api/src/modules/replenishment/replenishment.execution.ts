import type { ConfirmReplenishmentRequest, IneligibilityReason } from '@wms/contracts';
import type { EntityManager } from 'typeorm';
import { AppError } from '../../plugins/errors.js';
import { assertBatchScan, assertLocationScan, assertSkuScan } from '../catalog/scan.js';
import { assertBackingWithinStock } from '../inventory/claims.js';
import { moveStock } from '../inventory/ledger.js';
import { assertPlacement } from '../inventory/placement.js';
import { CLAIMING_STATUSES_SQL, findBalanceState, REMAINING_SQL } from '../inventory/stock-state.js';
import type { CommandContext } from '../operations/run-command.js';
import type { ConfirmEffects, TaskConfirmHandler, TaskConfirmHandlers } from '../tasks/task.commands.js';
import { recordProgress, remainingOf, taskAuditState, type TaskRecord } from '../tasks/task.repository.js';

type Queryable = Pick<EntityManager, 'query'>;

/**
 * Source states that stop normal replenishment work (D-035 policy 1 and the eligibility rules):
 * expired, frozen pending reconciliation, blocked or inactive location, or missing mandatory
 * tracking metadata. Moving such stock to a pick face would put ineligible units in front of
 * pickers, so it is refused rather than moved.
 */
const UNUSABLE_SOURCE: IneligibilityReason[] = ['EXPIRED', 'FROZEN', 'LOCATION_BLOCKED', 'LOCATION_INACTIVE', 'MISSING_METADATA'];

/** Recheck a replenishment source under the warehouse lock (start and confirmation). */
export async function requireReplenishmentSource(ctx: CommandContext, task: TaskRecord) {
  if (!task.sourceBalanceId || !task.lotId || !task.skuId) throw new Error(`Replenishment task ${task.id} has no source.`);
  const source = await findBalanceState(ctx.manager, ctx.warehouse.id, task.sourceBalanceId, ctx.businessDate);
  if (!source) throw new AppError(404, 'NOT_FOUND', 'Source balance not found.');
  if (source.condition !== 'ACCEPTED' || source.commitmentId !== null || source.lotId !== task.lotId || source.skuId !== task.skuId
    || source.locationType !== 'STORAGE') {
    throw new AppError(409, 'INVALID_TRANSITION', 'The source no longer matches the task.');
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
    for (const reason of source.ineligibleReasons) if (UNUSABLE_SOURCE.includes(reason)) reasons.push(`SOURCE_${reason}`);
    if (!source.frozen && source.reserved + source.claimed > source.quantity) reasons.push('SOURCE_SHORT');
  }
  return { executable: reasons.length === 0, reasons };
}

/** Active replenishment work of the warehouse, for read models. */
export const ACTIVE_REPLENISHMENT_SQL = `t.type = 'REPLENISHMENT' AND t.status IN ${CLAIMING_STATUSES_SQL}`;
