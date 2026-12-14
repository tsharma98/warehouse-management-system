import type {
  CloseInboundOrderRequest,
  CreateInboundOrderRequest,
  CreatePutawayTaskRequest,
  CreateQcTaskRequest,
  IdentifyGoodsRequest,
  InboundOrderSummary,
  RemoveStockRequest,
  RemoveUnidentifiedRequest,
  ReportUnexpectedGoodsRequest,
  Task,
  WarehouseException,
} from '@wms/contracts';
import { AppError } from '../../plugins/errors.js';
import { findLocation, findSku } from '../catalog/catalog.repository.js';
import { normalizeScan, resolveSkuScan } from '../catalog/scan.js';
import { assertBackingWithinStock, assertSourceClaimable } from '../inventory/claims.js';
import { addStock, createReceiptLayer, identifyUnidentified, removeStock } from '../inventory/ledger.js';
import { assertPlacement } from '../inventory/placement.js';
import { findBalanceState, locationLoad } from '../inventory/stock-state.js';
import type { CommandContext, CommandDefinition } from '../operations/run-command.js';
import { createException, requireException, requireExceptionDto, resolveException } from '../tasks/exception.repository.js';
import { closeTaskRemainder } from '../tasks/task.commands.js';
import { findTask, insertTask, requireAssignableUser, requireTaskDto, taskAuditState } from '../tasks/task.repository.js';
import { inboundOrderSummary } from './inbound.queries.js';
import { closeLineRemainder, findInboundLines, requireInboundOrder } from './inbound.repository.js';
import { requireInboundSource } from './inbound.source.js';

/**
 * Inbound commands (FR-002–FR-004, BP-11–BP-15; ARCHITECTURE §3), each one atomic in the command
 * kernel. Destination claims are checked with `assertPlacement` (NEW_CLAIM) before a task exists;
 * source claims with `assertSourceClaimable`; blocked or inactive locations never receive new work
 * (D-035). Unexpected goods never increase expected receipt quantities and are never eligible.
 */

const MANAGER = ['MANAGER'] as const;
const MEMBERS = ['MANAGER', 'WORKER'] as const;

const transition = (message: string, details?: unknown) => new AppError(409, 'INVALID_TRANSITION', message, details);

async function requireUsableLocation(ctx: CommandContext, locationId: string, what: string) {
  const location = await findLocation(ctx.manager, ctx.warehouse.id, locationId);
  if (!location) throw new AppError(404, 'NOT_FOUND', `${what} not found.`);
  if (!location.active || location.blocked) {
    throw new AppError(409, 'LOCATION_UNAVAILABLE', `${what} ${location.code} is ${location.active ? 'blocked' : 'inactive'}.`, {
      locationId,
    });
  }
  return location;
}

// ---------------------------------------------------------------- expectation

/**
 * Manager records an inbound expectation: a RECEIVING location and one line per active SKU, each
 * with one receipt task (destination = receiving location) whose expected quantity is a pending
 * incoming claim there, checked like any new claim (compatibility, capacity, weight; BP-01).
 */
export const createInboundOrderCommand: CommandDefinition<CreateInboundOrderRequest, InboundOrderSummary> = {
  name: 'inbound.create',
  roles: MANAGER,
  async execute(ctx, payload) {
    const [duplicate] = await ctx.manager.query<{ id: string }[]>(
      `SELECT id FROM wms.inbound_orders WHERE warehouse_id = $1 AND code = $2`,
      [ctx.warehouse.id, payload.code],
    );
    if (duplicate) throw new AppError(409, 'ALREADY_EXISTS', `Inbound expectation ${payload.code} already exists.`);
    const location = await requireUsableLocation(ctx, payload.receivingLocationId, 'Receiving location');
    if (location.type !== 'RECEIVING') {
      throw new AppError(400, 'VALIDATION_FAILED', `Location ${location.code} is not a RECEIVING location.`, [
        { path: 'receivingLocationId', message: 'Choose a receiving location.' },
      ]);
    }
    if (payload.receiptAssigneeUserId) await requireAssignableUser(ctx, payload.receiptAssigneeUserId);

    const [order] = await ctx.manager.query<{ id: string }[]>(
      `INSERT INTO wms.inbound_orders (warehouse_id, code, expected_date, receiving_location_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $5) RETURNING id`,
      [ctx.warehouse.id, payload.code, payload.expectedDate, location.id, ctx.now],
    );
    if (!order) throw new Error('Inbound order insert returned no row.');

    for (const [index, line] of payload.lines.entries()) {
      const sku = await findSku(ctx.manager, ctx.warehouse.id, line.skuId);
      if (!sku) throw new AppError(404, 'NOT_FOUND', 'SKU not found.', { path: `lines.${index}.skuId` });
      if (!sku.active) {
        throw new AppError(400, 'VALIDATION_FAILED', `SKU ${sku.code} is inactive.`, [{ path: `lines.${index}.skuId`, message: 'Choose an active SKU.' }]);
      }
      // Earlier lines' receipt tasks are already inserted, so their claims count here.
      await assertPlacement(ctx, { locationId: location.id, skuId: sku.id, quantity: line.expectedQuantity, mode: 'NEW_CLAIM' });
      const [inserted] = await ctx.manager.query<{ id: string }[]>(
        `INSERT INTO wms.inbound_lines (warehouse_id, inbound_order_id, line_no, sku_id, expected, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
        [ctx.warehouse.id, order.id, index + 1, sku.id, line.expectedQuantity, ctx.now],
      );
      if (!inserted) throw new Error('Inbound line insert returned no row.');
      const taskId = await insertTask(ctx, {
        type: 'RECEIPT',
        planned: line.expectedQuantity,
        assigneeUserId: payload.receiptAssigneeUserId,
        skuId: sku.id,
        destinationLocationId: location.id,
        inboundLineId: inserted.id,
      });
      await ctx.audit({
        entityType: 'task',
        entityId: taskId,
        action: 'task.create',
        after: { type: 'RECEIPT', inboundLineId: inserted.id, skuId: sku.id, planned: line.expectedQuantity, assigneeUserId: payload.receiptAssigneeUserId },
      });
    }
    const summary = await inboundOrderSummary(ctx.manager, ctx.warehouse.id, order.id);
    await ctx.audit({ entityType: 'inbound_order', entityId: order.id, action: 'inbound.create', after: { ...payload, id: order.id } });
    return { outcome: 'APPLIED', status: 201, result: summary };
  },
};

/**
 * Manager closes the expectation (CLOSED is explicit). Each line's unreceived remainder is closed
 * short: an unstarted receipt task is cancelled; a receipt task whose outcome was reported
 * (EXCEPTION) is closed short and its discrepancy resolved. A receipt still IN_PROGRESS refuses the
 * close until its assignee reports the outcome. No physical change.
 */
export const closeInboundOrderCommand: CommandDefinition<CloseInboundOrderRequest, InboundOrderSummary> = {
  name: 'inbound.close',
  roles: MANAGER,
  reason: (payload) => payload.reason ?? undefined,
  async execute(ctx, payload) {
    const order = await requireInboundOrder(ctx, ctx.target);
    if (order.closedAt) throw transition('The inbound expectation is already closed.');
    const lines = await findInboundLines(ctx.manager, ctx.warehouse.id, order.id);
    const open = lines.filter((line) => line.expected - line.received - line.closedShort > 0);
    if (open.length > 0 && !payload.reason) {
      throw new AppError(400, 'VALIDATION_FAILED', 'A reason is required to close an expectation short.', [
        { path: 'reason', message: 'Explain why the remainder will not be received.' },
      ]);
    }
    const tasks = new Map<string, NonNullable<Awaited<ReturnType<typeof findTask>>>>();
    for (const line of open) {
      const task = await findTask(ctx.manager, ctx.warehouse.id, line.receiptTaskId);
      if (!task) throw new Error(`Receipt task of line ${line.id} missing.`);
      if (task.status === 'IN_PROGRESS') {
        throw transition(`Line ${line.lineNo} is still being received: its assignee must report the remainder outcome first.`, {
          lineId: line.id,
          taskId: task.id,
        });
      }
      tasks.set(line.id, task);
    }
    const closed: { lineId: string; closedShort: number }[] = [];
    for (const line of open) {
      const task = tasks.get(line.id)!;
      const remainder = line.expected - line.received - line.closedShort;
      if (task.status === 'OPEN') {
        await ctx.manager.query(
          `UPDATE wms.tasks SET status = 'CANCELLED', version = version + 1, updated_at = $3 WHERE warehouse_id = $1 AND id = $2`,
          [ctx.warehouse.id, task.id, ctx.now],
        );
        await closeLineRemainder(ctx, line.id, remainder);
        await ctx.audit({ entityType: 'task', entityId: task.id, action: 'task.cancel', before: taskAuditState(task), after: { status: 'CANCELLED', reason: payload.reason } });
      } else if (task.status === 'EXCEPTION') {
        await closeTaskRemainder(ctx, task, { outcome: 'CLOSE_SHORT', reason: payload.reason, inboundOrderClosed: true });
        await ctx.audit({ entityType: 'task', entityId: task.id, action: 'task.close-short', before: taskAuditState(task), after: { status: 'COMPLETED', closedShort: task.closedShort + remainder, reason: payload.reason } });
      } else {
        throw new Error(`Receipt task ${task.id} is ${task.status} with ${remainder} units unreceived.`);
      }
      closed.push({ lineId: line.id, closedShort: remainder });
    }
    await ctx.manager.query(
      `UPDATE wms.inbound_orders SET closed_at = $3, closed_by_user_id = $4, version = version + 1, updated_at = $3
        WHERE warehouse_id = $1 AND id = $2`,
      [ctx.warehouse.id, order.id, ctx.now, ctx.actor.userId],
    );
    await ctx.audit({ entityType: 'inbound_order', entityId: order.id, action: 'inbound.close', before: { closed: false }, after: { closed: true, reason: payload.reason, closedShort: closed } });
    return { outcome: 'APPLIED', result: await inboundOrderSummary(ctx.manager, ctx.warehouse.id, order.id) };
  },
};

// ---------------------------------------------------------------- unexpected and unidentified goods

/** A manager, or a worker who has started a receipt task of this order (the delivery they are receiving). */
async function assertMayReportOnOrder(ctx: CommandContext, orderId: string): Promise<void> {
  if (ctx.actor.role === 'MANAGER') return;
  const [row] = await ctx.manager.query<{ id: string }[]>(
    `SELECT t.id FROM wms.tasks t JOIN wms.inbound_lines il ON il.id = t.inbound_line_id
      WHERE t.warehouse_id = $1 AND il.inbound_order_id = $2 AND t.type = 'RECEIPT'
        AND t.assignee_user_id = $3 AND t.started_at IS NOT NULL
      LIMIT 1`,
    [ctx.warehouse.id, orderId, ctx.actor.userId],
  );
  if (!row) throw new AppError(403, 'FORBIDDEN', 'Only a manager or the worker receiving this delivery can report its unexpected goods.');
}

/**
 * Unexpected goods with the delivery (BP-12–BP-14). NOT_ACCEPTED: a discrepancy only. ACCEPTED: a
 * catalogued SKU taken as a separate RESTRICTED receipt layer at the receiving location (placement
 * NEW_CLAIM), outside the line counters, documented by an exception referencing it. UNIDENTIFIED:
 * quantity-bearing exception custody at the receiving location; counted in occupancy and as
 * unknown weight, so a weight-limited location refuses it (BP-01).
 */
export const reportUnexpectedGoodsCommand: CommandDefinition<ReportUnexpectedGoodsRequest, WarehouseException> = {
  name: 'inbound.report-unexpected',
  roles: MEMBERS,
  async execute(ctx, payload) {
    const order = await requireInboundOrder(ctx, ctx.target);
    await assertMayReportOnOrder(ctx, order.id);
    if (order.closedAt) throw transition('The inbound expectation is closed.');
    const location = await requireUsableLocation(ctx, order.receivingLocationId, 'Receiving location');
    let exceptionId: string;

    switch (payload.disposition) {
      case 'NOT_ACCEPTED': {
        const sku = payload.skuScan ? await resolveSkuScan(ctx.manager, ctx.warehouse.id, payload.skuScan) : undefined;
        exceptionId = await createException(ctx, {
          type: 'UNEXPECTED_GOODS',
          inboundOrderId: order.id,
          observed: {
            disposition: 'NOT_ACCEPTED',
            quantity: payload.quantity,
            scanned: payload.skuScan === null ? null : normalizeScan(payload.skuScan),
            skuId: sku?.id ?? null,
            skuCode: sku?.code ?? null,
            description: payload.description,
            receivingLocationCode: location.code,
            reportedByRole: ctx.actor.role,
          },
        });
        break;
      }
      case 'ACCEPTED': {
        const sku = await resolveSkuScan(ctx.manager, ctx.warehouse.id, payload.skuScan);
        if (!sku) {
          throw new AppError(409, 'IDENTITY_MISMATCH', 'No catalogued SKU matches this scan. Report the goods as unidentified.', {
            field: 'sku',
            scanned: normalizeScan(payload.skuScan),
          });
        }
        await assertPlacement(ctx, { locationId: location.id, skuId: sku.id, quantity: payload.quantity, mode: 'NEW_CLAIM' });
        const lot = await createReceiptLayer(ctx, { skuId: sku.id, batchCode: payload.batchCode, expiryDate: payload.expiryDate });
        const { balance } = await addStock(ctx, {
          type: 'RECEIPT',
          to: { locationId: location.id, lotId: lot.id, condition: 'RESTRICTED', commitmentId: null },
          quantity: payload.quantity,
        });
        exceptionId = await createException(ctx, {
          type: 'UNEXPECTED_GOODS',
          inboundOrderId: order.id,
          balanceId: balance.id,
          observed: {
            disposition: 'ACCEPTED',
            quantity: payload.quantity,
            scanned: normalizeScan(payload.skuScan),
            skuId: sku.id,
            skuCode: sku.code,
            lotId: lot.id,
            batchCode: lot.batchCode,
            expiryDate: lot.expiryDate,
            note: payload.note,
            receivingLocationCode: location.code,
            reportedByRole: ctx.actor.role,
          },
        });
        break;
      }
      case 'UNIDENTIFIED': {
        for (const identifier of payload.identifiers) {
          const sku = await resolveSkuScan(ctx.manager, ctx.warehouse.id, identifier);
          if (sku) {
            throw new AppError(400, 'VALIDATION_FAILED', `Identifier ${identifier} is catalogued SKU ${sku.code}: report the goods as that SKU.`, [
              { path: 'identifiers', message: `${identifier} matches ${sku.code}.` },
            ]);
          }
        }
        const load = await locationLoad(ctx.manager, ctx.warehouse.id, location.id);
        if (location.unitCapacity !== null && load.effectiveUnits + BigInt(payload.quantity) > BigInt(location.unitCapacity)) {
          throw new AppError(409, 'CAPACITY_EXCEEDED', `Location ${location.code} does not have capacity for ${payload.quantity} more units.`, {
            locationId: location.id,
            unitCapacity: location.unitCapacity,
            effectiveUnits: Number(load.effectiveUnits),
            requested: payload.quantity,
          });
        }
        if (location.maxWeightG !== null) {
          throw new AppError(409, 'WEIGHT_UNKNOWN', `Location ${location.code} has a weight limit and unidentified goods have no known weight.`, {
            locationId: location.id,
          });
        }
        exceptionId = await createException(ctx, {
          type: 'UNIDENTIFIED_GOODS',
          inboundOrderId: order.id,
          locationId: location.id,
          unidentifiedQuantity: payload.quantity,
          arrivalAt: ctx.now,
          observed: {
            disposition: 'UNIDENTIFIED',
            quantity: payload.quantity,
            identifiers: payload.identifiers,
            description: payload.description,
            receivingLocationCode: location.code,
            reportedByRole: ctx.actor.role,
          },
        });
        break;
      }
    }
    return { outcome: 'APPLIED', status: 201, result: await requireExceptionDto(ctx.manager, ctx.warehouse.id, exceptionId) };
  },
};

async function requireUnidentified(ctx: CommandContext) {
  const exception = await requireException(ctx, ctx.target);
  if (exception.type !== 'UNIDENTIFIED_GOODS' || exception.unidentifiedQuantity === null) {
    throw new AppError(404, 'NOT_FOUND', 'Unidentified-goods exception not found.');
  }
  if (exception.status !== 'OPEN') throw transition('The exception is already resolved.');
  return exception;
}

async function resolveWhenEmpty(ctx: CommandContext, exceptionId: string): Promise<void> {
  const exception = await requireException(ctx, exceptionId);
  if (exception.status === 'OPEN' && exception.unidentifiedRemaining === 0) {
    await resolveException(ctx, exceptionId, { outcome: 'ALL_UNITS_RECONCILED' });
  }
}

/**
 * Manager identification (BP-14, D-035): `identifyUnidentified` converts units atomically into a
 * RESTRICTED layer of the SKU with the original arrival time. The exception resolves once nothing
 * unidentified remains.
 */
export const identifyGoodsCommand: CommandDefinition<IdentifyGoodsRequest, WarehouseException> = {
  name: 'exception.identify',
  roles: MANAGER,
  async execute(ctx, payload) {
    const exception = await requireUnidentified(ctx);
    await identifyUnidentified(ctx, { exceptionId: exception.id, ...payload });
    await resolveWhenEmpty(ctx, exception.id);
    return { outcome: 'APPLIED', result: await requireExceptionDto(ctx.manager, ctx.warehouse.id, exception.id) };
  },
};

/** Manager-authorized verified removal of unidentified goods: the remaining counter decreases, audited. */
export const removeUnidentifiedCommand: CommandDefinition<RemoveUnidentifiedRequest, WarehouseException> = {
  name: 'exception.remove-unidentified',
  roles: MANAGER,
  reason: (payload) => payload.reason,
  async execute(ctx, payload) {
    const exception = await requireUnidentified(ctx);
    const remaining = exception.unidentifiedRemaining ?? 0;
    if (payload.quantity > remaining) {
      throw new AppError(409, 'INSUFFICIENT_STOCK', `Only ${remaining} unidentified units remain.`, { remaining, requested: payload.quantity });
    }
    await ctx.manager.query(
      `UPDATE wms.exceptions SET unidentified_removed = unidentified_removed + $3, version = version + 1, updated_at = $4
        WHERE warehouse_id = $1 AND id = $2`,
      [ctx.warehouse.id, exception.id, payload.quantity, ctx.now],
    );
    await ctx.audit({
      entityType: 'exception',
      entityId: exception.id,
      action: 'exception.remove-unidentified',
      before: { unidentifiedRemaining: remaining },
      after: { unidentifiedRemaining: remaining - payload.quantity, quantity: payload.quantity, reason: payload.reason },
    });
    await resolveWhenEmpty(ctx, exception.id);
    return { outcome: 'APPLIED', result: await requireExceptionDto(ctx.manager, ctx.warehouse.id, exception.id) };
  },
};

// ---------------------------------------------------------------- QC and putaway tasks

/** Manager: a QC task on PENDING_QC stock, or on QC_HOLD stock to release the hold by re-inspection. */
export const createQcTaskCommand: CommandDefinition<CreateQcTaskRequest, Task> = {
  name: 'qc-task.create',
  roles: MANAGER,
  async execute(ctx, payload) {
    const source = await requireInboundSource(ctx, payload.sourceBalanceId);
    if (!source) throw new AppError(404, 'NOT_FOUND', 'Balance not found.');
    if ((source.condition !== 'PENDING_QC' && source.condition !== 'QC_HOLD') || source.commitmentId !== null) {
      throw transition('Only stock pending QC or on QC hold can be inspected.', { condition: source.condition });
    }
    await requireUsableLocation(ctx, source.locationId, 'Location');
    await assertSourceClaimable(ctx, { balanceId: source.id, quantity: payload.quantity });
    if (payload.assigneeUserId) await requireAssignableUser(ctx, payload.assigneeUserId);
    const taskId = await insertTask(ctx, {
      type: 'QC',
      planned: payload.quantity,
      assigneeUserId: payload.assigneeUserId,
      skuId: source.skuId,
      lotId: source.lotId,
      sourceBalanceId: source.id,
    });
    await assertBackingWithinStock(ctx, source.id);
    await ctx.audit({ entityType: 'task', entityId: taskId, action: 'task.create', after: { type: 'QC', ...payload } });
    return { outcome: 'APPLIED', status: 201, result: await requireTaskDto(ctx.manager, ctx.warehouse.id, taskId) };
  },
};

/**
 * Manager: directed putaway of accepted inbound stock (ACCEPTED, not yet in STORAGE) to a STORAGE
 * location. The source claim and the destination claim (compatibility, single SKU, capacity and
 * weight with pending incoming; AT-04, AT-05, AT-23) are checked before the task exists.
 */
export const createPutawayTaskCommand: CommandDefinition<CreatePutawayTaskRequest, Task> = {
  name: 'putaway-task.create',
  roles: MANAGER,
  async execute(ctx, payload) {
    const source = await requireInboundSource(ctx, payload.sourceBalanceId);
    if (!source) throw new AppError(404, 'NOT_FOUND', 'Balance not found.');
    if (source.condition !== 'ACCEPTED' || source.commitmentId !== null || source.locationType === 'STORAGE') {
      throw transition('Putaway moves accepted inbound stock that is not yet in storage.', {
        condition: source.condition,
        locationType: source.locationType,
      });
    }
    await requireUsableLocation(ctx, source.locationId, 'Source location');
    const destination = await findLocation(ctx.manager, ctx.warehouse.id, payload.destinationLocationId);
    if (!destination) throw new AppError(404, 'NOT_FOUND', 'Destination location not found.');
    if (destination.type !== 'STORAGE') {
      throw new AppError(409, 'INCOMPATIBLE_LOCATION', `Putaway destination ${destination.code} is not a STORAGE location.`, {
        locationId: destination.id,
      });
    }
    await assertSourceClaimable(ctx, { balanceId: source.id, quantity: payload.quantity });
    await assertPlacement(ctx, { locationId: destination.id, skuId: source.skuId, quantity: payload.quantity, mode: 'NEW_CLAIM' });
    if (payload.assigneeUserId) await requireAssignableUser(ctx, payload.assigneeUserId);
    const taskId = await insertTask(ctx, {
      type: 'PUTAWAY',
      planned: payload.quantity,
      assigneeUserId: payload.assigneeUserId,
      skuId: source.skuId,
      lotId: source.lotId,
      sourceBalanceId: source.id,
      destinationLocationId: destination.id,
    });
    await assertBackingWithinStock(ctx, source.id);
    await ctx.audit({ entityType: 'task', entityId: taskId, action: 'task.create', after: { type: 'PUTAWAY', ...payload } });
    return { outcome: 'APPLIED', status: 201, result: await requireTaskDto(ctx.manager, ctx.warehouse.id, taskId) };
  },
};

// ---------------------------------------------------------------- authorized removal

export interface RemoveStockResult {
  balanceId: string;
  removed: number;
  remaining: number;
  movementId: string;
}

/**
 * Manager-authorized verified removal of REJECTED or RESTRICTED stock (FR-003: rejected goods leave
 * custody only on authorized actual removal; BP-15 for accepted unexpected goods): an external
 * REMOVAL movement with the stated reason. Units claimed by active tasks cannot be removed. An
 * unexpected-goods report whose restricted stock is fully removed is resolved.
 */
export const removeStockCommand: CommandDefinition<RemoveStockRequest, RemoveStockResult> = {
  name: 'inbound.remove-stock',
  roles: MANAGER,
  reason: (payload) => payload.reason,
  async execute(ctx, payload) {
    const balance = await findBalanceState(ctx.manager, ctx.warehouse.id, ctx.target, ctx.businessDate);
    if (!balance) throw new AppError(404, 'NOT_FOUND', 'Balance not found.');
    if ((balance.condition !== 'REJECTED' && balance.condition !== 'RESTRICTED') || balance.commitmentId !== null) {
      throw transition('Only rejected or restricted stock is removed here.', { condition: balance.condition });
    }
    await assertSourceClaimable(ctx, { balanceId: balance.id, quantity: payload.quantity });
    const movement = await removeStock(ctx, { type: 'REMOVAL', fromBalanceId: balance.id, quantity: payload.quantity });
    await assertBackingWithinStock(ctx, balance.id);
    const remaining = balance.quantity - payload.quantity;
    await ctx.audit({
      entityType: 'inventory_balance',
      entityId: balance.id,
      action: 'stock.remove',
      before: { quantity: balance.quantity, condition: balance.condition },
      after: { quantity: remaining, removed: payload.quantity, reason: payload.reason, movementId: movement.id },
    });
    if (remaining === 0) {
      const reports = await ctx.manager.query<{ id: string }[]>(
        `SELECT id FROM wms.exceptions WHERE warehouse_id = $1 AND balance_id = $2 AND status = 'OPEN' AND type = 'UNEXPECTED_GOODS'`,
        [ctx.warehouse.id, balance.id],
      );
      for (const report of reports) await resolveException(ctx, report.id, { outcome: 'REMOVED', reason: payload.reason });
    }
    return { outcome: 'APPLIED', result: { balanceId: balance.id, removed: payload.quantity, remaining, movementId: movement.id } };
  },
};
