import type { ConfirmPutawayRequest, ConfirmQcRequest, ConfirmReceiptRequest, StockCondition } from '@wms/contracts';
import { AppError } from '../../plugins/errors.js';
import { assertBatchScan, assertLocationScan, assertSkuScan } from '../catalog/scan.js';
import { assertBackingWithinStock } from '../inventory/claims.js';
import { addStock, createReceiptLayer, moveStock, type BalanceRecord } from '../inventory/ledger.js';
import { assertPlacement } from '../inventory/placement.js';
import type { CommandContext } from '../operations/run-command.js';
import type { ConfirmEffects, TaskConfirmHandler, TaskConfirmHandlers } from '../tasks/task.commands.js';
import { recordProgress, remainingOf, taskAuditState, type TaskRecord } from '../tasks/task.repository.js';
import { addLineReceived, requireReceiptLine } from './inbound.repository.js';
import { requireInboundSource } from './inbound.source.js';

/**
 * Inbound confirmations, called through `task.confirm` (the one physical-confirmation path) after
 * the generic checks: the actor is the assignee, the task is IN_PROGRESS and the payload type
 * matches. Each handler first verifies the scanned identities and the quantity, with no write
 * before a rejection (AT-17), then records the ledger movements, progress and audit atomically.
 * A task's own claim is converted as stock moves (placement CONFIRM mode), never added twice.
 */

function assertWithinRemaining(task: TaskRecord, quantity: number, hint: string): void {
  const remaining = remainingOf(task);
  if (quantity > remaining) {
    throw new AppError(409, 'QUANTITY_EXCEEDS_REMAINING', `Only ${remaining} units remain on this task. ${hint}`, {
      remaining,
      requested: quantity,
    });
  }
}

async function requireSource(ctx: CommandContext, task: TaskRecord): Promise<BalanceRecord & { batchCode: string | null; skuId: string }> {
  if (!task.sourceBalanceId || !task.lotId || !task.skuId) throw new Error(`${task.type} task ${task.id} has no source.`);
  const source = await requireInboundSource(ctx, task.sourceBalanceId);
  const conditionValid = task.type === 'QC'
    ? source.condition === 'PENDING_QC' || source.condition === 'QC_HOLD'
    : source.condition === 'ACCEPTED' && source.locationType !== 'STORAGE';
  if (!conditionValid || source.commitmentId !== null || source.lotId !== task.lotId || source.skuId !== task.skuId) {
    throw new AppError(409, 'INVALID_TRANSITION', 'The source no longer matches the task.');
  }
  return source;
}

async function auditConfirm(ctx: CommandContext, before: TaskRecord, after: TaskRecord, details: Record<string, unknown>) {
  await ctx.audit({
    entityType: 'task',
    entityId: before.id,
    action: 'task.confirm',
    before: taskAuditState(before),
    after: { ...taskAuditState(after), ...details },
  });
}

/**
 * Receipt (FR-002, BP-11): the receiving location and the line's SKU are verified; the observed
 * batch and expiry become a new receipt layer of this line (one per receipt event, never merged,
 * receipt time = now). Stock enters PENDING_QC at the receiving location through a RECEIPT
 * movement. More than the line's remainder is refused: excess is reported as unexpected goods.
 */
const confirmReceipt: TaskConfirmHandler = async (ctx, task, request) => {
  const payload = request as ConfirmReceiptRequest;
  if (!task.inboundLineId || !task.skuId || !task.destinationLocationId) throw new Error(`Receipt task ${task.id} is incomplete.`);
  const { line, order } = await requireReceiptLine(ctx, task.inboundLineId);
  if (order.closedAt) throw new AppError(409, 'INVALID_TRANSITION', 'The inbound expectation is closed.');
  await assertLocationScan(ctx, task.destinationLocationId, payload.locationScan);
  await assertSkuScan(ctx, task.skuId, payload.skuScan);
  assertWithinRemaining(task, payload.quantity, 'Report any excess as unexpected goods.');
  await assertPlacement(ctx, { locationId: task.destinationLocationId, skuId: task.skuId, quantity: payload.quantity, mode: 'CONFIRM' });

  const lot = await createReceiptLayer(ctx, {
    skuId: task.skuId,
    batchCode: payload.batchCode,
    expiryDate: payload.expiryDate,
    inboundLineId: line.id,
  });
  const { movement, balance } = await addStock(ctx, {
    type: 'RECEIPT',
    to: { locationId: task.destinationLocationId, lotId: lot.id, condition: 'PENDING_QC', commitmentId: null },
    quantity: payload.quantity,
    taskId: task.id,
  });
  await addLineReceived(ctx, line.id, payload.quantity);
  const after = await recordProgress(ctx, task, payload.quantity);
  await auditConfirm(ctx, task, after, {
    quantity: payload.quantity,
    lotId: lot.id,
    balanceId: balance.id,
    batchCode: lot.batchCode,
    expiryDate: lot.expiryDate,
    inboundOrderId: order.id,
    lineReceived: line.received + payload.quantity,
  });
  return { movementIds: [movement.id], lotId: lot.id } satisfies ConfirmEffects;
};

/**
 * Inspection (FR-003): units of the source balance (PENDING_QC, or QC_HOLD for a hold release)
 * are split in place into ACCEPTED, QC_HOLD and REJECTED through QC movements. Units that keep
 * the source condition (held from a hold) do not move. Everything stays accountable; rejected
 * stock leaves only by an authorized removal.
 */
const confirmQc: TaskConfirmHandler = async (ctx, task, request) => {
  const payload = request as ConfirmQcRequest;
  const source = await requireSource(ctx, task);
  await assertLocationScan(ctx, source.locationId, payload.locationScan);
  await assertSkuScan(ctx, source.skuId, payload.skuScan);
  assertBatchScan(source.batchCode, payload.batchScan);
  const total = payload.accepted + payload.held + payload.rejected;
  if (total < 1) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Inspect at least one unit.', [{ path: 'accepted', message: 'Enter the inspected quantities.' }]);
  }
  assertWithinRemaining(task, total, 'Create another QC task for further units.');

  const outcomes: [StockCondition, number][] = [
    ['ACCEPTED', payload.accepted],
    ['QC_HOLD', payload.held],
    ['REJECTED', payload.rejected],
  ];
  const movementIds: string[] = [];
  for (const [condition, quantity] of outcomes) {
    if (quantity === 0 || condition === source.condition) continue;
    const { movement } = await moveStock(ctx, {
      type: 'QC',
      fromBalanceId: source.id,
      to: { locationId: source.locationId, condition, commitmentId: null },
      quantity,
      taskId: task.id,
    });
    movementIds.push(movement.id);
  }
  const after = await recordProgress(ctx, task, total);
  await assertBackingWithinStock(ctx, source.id);
  await auditConfirm(ctx, task, after, {
    inspected: total,
    accepted: payload.accepted,
    held: payload.held,
    rejected: payload.rejected,
    sourceCondition: source.condition,
  });
  return { movementIds, lotId: null } satisfies ConfirmEffects;
};

/**
 * Directed putaway (FR-004, INV-07, INV-15): source location, SKU, batch and destination are
 * verified; the destination is revalidated in CONFIRM mode (the task's own claim converts into
 * stock; blocked, incompatible, mixed or over-limit destinations are refused). The PUTAWAY move
 * keeps the receipt layer (and so its age) and conserves physical stock.
 */
const confirmPutaway: TaskConfirmHandler = async (ctx, task, request) => {
  const payload = request as ConfirmPutawayRequest;
  if (!task.destinationLocationId) throw new Error(`Putaway task ${task.id} has no destination.`);
  const source = await requireSource(ctx, task);
  await assertLocationScan(ctx, source.locationId, payload.sourceLocationScan);
  await assertSkuScan(ctx, source.skuId, payload.skuScan);
  assertBatchScan(source.batchCode, payload.batchScan);
  await assertLocationScan(ctx, task.destinationLocationId, payload.destinationLocationScan);
  assertWithinRemaining(task, payload.quantity, 'Report a discrepancy if more units are at the source.');
  await assertPlacement(ctx, { locationId: task.destinationLocationId, skuId: source.skuId, quantity: payload.quantity, mode: 'CONFIRM' });

  const { movement, destination } = await moveStock(ctx, {
    type: 'PUTAWAY',
    fromBalanceId: source.id,
    to: { locationId: task.destinationLocationId, condition: 'ACCEPTED', commitmentId: null },
    quantity: payload.quantity,
    taskId: task.id,
  });
  const after = await recordProgress(ctx, task, payload.quantity);
  await assertBackingWithinStock(ctx, source.id);
  await auditConfirm(ctx, task, after, { quantity: payload.quantity, destinationBalanceId: destination.id });
  return { movementIds: [movement.id], lotId: null } satisfies ConfirmEffects;
};

/** The inbound task types' confirmation handlers, registered with `task.confirm`. */
export const inboundConfirmHandlers: TaskConfirmHandlers = {
  RECEIPT: confirmReceipt,
  QC: confirmQc,
  PUTAWAY: confirmPutaway,
};
