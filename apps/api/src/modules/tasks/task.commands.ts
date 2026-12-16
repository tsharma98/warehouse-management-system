import { outboundStart, outboundReport, taskOrder, invalid } from '../outbound/outbound.service.js';
import { afterOutboundConfirmation } from '../recovery/recovery.commands.js';
import { afterTaskConfirmation, requireReplenishmentSource } from '../replenishment/replenishment.execution.js';
import type {
  AssignTaskRequest,
  ConfirmTaskRequest,
  ConfirmTaskResult,
  ReportTaskExceptionRequest,
  ResolveExceptionRequest,
  Task,
  TaskType,
  WarehouseException,
} from '@wms/contracts';
import { AppError } from '../../plugins/errors.js';
import { assertQualified } from '../auto-assignment/qualifications.js';
import { findLocation } from '../catalog/catalog.repository.js';
import { closeLineRemainder, inboundOrderIdOfTask } from '../inbound/inbound.repository.js';
import { requireInboundSource } from '../inbound/inbound.source.js';
import type { CommandContext, CommandDefinition } from '../operations/run-command.js';
import {
  createException,
  requireException,
  requireExceptionDto,
  resolveException,
  resolveTaskDiscrepancies,
} from './exception.repository.js';
import {
  remainingOf,
  requireAssignableUser,
  requireAssignee,
  requireTask,
  requireTaskDto,
  taskAuditState,
  type TaskRecord,
} from './task.repository.js';

/**
 * The generic task lifecycle (ARCHITECTURE §3, D-022): OPEN → IN_PROGRESS by an explicit start of
 * the current assignee; confirmations of a positive actual quantity ≤ remaining, repeatable, until
 * COMPLETED; a reported exception → EXCEPTION (claims retained) until a manager resumes it or
 * closes the remainder short; only unstarted tasks are assigned, reassigned or cancelled (BP-19).
 * A manager executes only tasks assigned to themselves (BP-18). Every command runs in the kernel
 * (warehouse lock, idempotent replay, audit).
 */

const MANAGER = ['MANAGER'] as const;
const MEMBERS = ['MANAGER', 'WORKER'] as const;

const transition = (message: string, details?: unknown) => new AppError(409, 'INVALID_TRANSITION', message, details);

async function auditTask(ctx: CommandContext, action: string, before: TaskRecord, after: TaskRecord, extra: Record<string, unknown> = {}) {
  await ctx.audit({
    entityType: 'task',
    entityId: before.id,
    action,
    before: taskAuditState(before),
    after: { ...taskAuditState(after), ...extra },
  });
}

/** A location the task works from or to must be active and unblocked to start (D-035 policy 1). */
async function assertUsableLocation(ctx: CommandContext, locationId: string, role: 'source' | 'destination') {
  const location = await findLocation(ctx.manager, ctx.warehouse.id, locationId);
  if (!location) throw new AppError(404, 'NOT_FOUND', 'Location not found.');
  if (!location.active || location.blocked) {
    throw new AppError(409, 'LOCATION_UNAVAILABLE', `The ${role} location ${location.code} is ${location.active ? 'blocked' : 'inactive'}.`, {
      locationId,
      role,
    });
  }
}

// ---------------------------------------------------------------- assign / start / cancel

export const assignTaskCommand: CommandDefinition<AssignTaskRequest, Task> = {
  name: 'task.assign',
  roles: MANAGER,
  async execute(ctx, payload) {
    const task = await requireTask(ctx, ctx.target);
    if (task.status !== 'OPEN') throw transition('Only an unstarted task can be assigned. Started work must be reconciled first.');
    if (payload.assigneeUserId) {
      await requireAssignableUser(ctx, payload.assigneeUserId);
      // A manager override chooses among qualified members only (WF-03).
      await assertQualified(ctx, task.id, payload.assigneeUserId);
    }
    await ctx.manager.query(
      `UPDATE wms.tasks SET assignee_user_id = $3, version = version + 1, updated_at = $4 WHERE warehouse_id = $1 AND id = $2`,
      [ctx.warehouse.id, task.id, payload.assigneeUserId, ctx.now],
    );
    await auditTask(ctx, 'task.assign', task, { ...task, assigneeUserId: payload.assigneeUserId });
    return { outcome: 'APPLIED', result: await requireTaskDto(ctx.manager, ctx.warehouse.id, task.id) };
  },
};

export const startTaskCommand: CommandDefinition<Record<string, never>, Task> = {
  name: 'task.start',
  roles: MEMBERS,
  async execute(ctx) {
    const task = await requireTask(ctx, ctx.target);
    requireAssignee(ctx, task);
    if (task.status !== 'OPEN') throw transition(`The task is ${task.status.toLowerCase().replace('_', ' ')}, not waiting to start.`);
    // Physical execution starts only for a member who still meets the task's requirements (WF-03).
    await assertQualified(ctx, task.id, ctx.actor.userId, 'self');
    if (!(await outboundStart(ctx,task))) return { outcome: 'HELD', result: await requireTaskDto(ctx.manager,ctx.warehouse.id,task.id) };
    if (task.sourceBalanceId && task.type !== 'RECOVERY') {
      if (task.type === 'QC' || task.type === 'PUTAWAY') await requireInboundSource(ctx, task.sourceBalanceId);
      if (task.type === 'REPLENISHMENT') await requireReplenishmentSource(ctx, task);
      const [source] = await ctx.manager.query<{ location_id: string }[]>(
        `SELECT location_id FROM wms.inventory_balances WHERE warehouse_id = $1 AND id = $2`,
        [ctx.warehouse.id, task.sourceBalanceId],
      );
      if (source) await assertUsableLocation(ctx, source.location_id, 'source');
    }
    if (task.destinationLocationId) await assertUsableLocation(ctx, task.destinationLocationId, 'destination');
    await ctx.manager.query(
      `UPDATE wms.tasks SET status = 'IN_PROGRESS', started_at = $3, version = version + 1, updated_at = $3
        WHERE warehouse_id = $1 AND id = $2`,
      [ctx.warehouse.id, task.id, ctx.now],
    );
    await auditTask(ctx, 'task.start', task, { ...task, status: 'IN_PROGRESS' });
    return { outcome: 'APPLIED', result: await requireTaskDto(ctx.manager, ctx.warehouse.id, task.id) };
  },
};

export const cancelTaskCommand: CommandDefinition<{ reason: string }, Task> = {
  name: 'task.cancel',
  roles: MANAGER,
  reason: (payload) => payload.reason,
  async execute(ctx, payload) {
    const task = await requireTask(ctx, ctx.target);
    if (task.status !== 'OPEN') {
      throw transition('Only an unstarted task can be cancelled. Started work is reconciled through its exception or closed short.');
    }
    // A pick belongs to its order's reserved backing; other unstarted outbound work only holds claims.
    if (task.type === 'PICK') throw invalid('A pick is withdrawn by replacing the backing of its order or cancelling the order.');
    if (task.type === 'RECEIPT') throw transition('A receipt task ends when its inbound expectation is closed (short if needed).');
    await ctx.manager.query(
      `UPDATE wms.tasks SET status = 'CANCELLED', version = version + 1, updated_at = $3 WHERE warehouse_id = $1 AND id = $2`,
      [ctx.warehouse.id, task.id, ctx.now],
    );
    await auditTask(ctx, 'task.cancel', task, { ...task, status: 'CANCELLED' }, { reason: payload.reason, released: remainingOf(task) });
    return { outcome: 'APPLIED', result: await requireTaskDto(ctx.manager, ctx.warehouse.id, task.id) };
  },
};

// ---------------------------------------------------------------- confirm (one path for every physical confirmation)

export interface ConfirmEffects {
  movementIds: string[];
  lotId: string | null;
}

/**
 * Type-specific confirmation. Called with the task already checked: the actor is its assignee,
 * it is IN_PROGRESS and the payload type matches. The handler validates scans and quantities,
 * records the movements, updates progress with `recordProgress` and audits.
 */
export type TaskConfirmHandler = (ctx: CommandContext, task: TaskRecord, payload: ConfirmTaskRequest) => Promise<ConfirmEffects>;
export type TaskConfirmHandlers = Partial<Record<TaskType, TaskConfirmHandler>>;

export function confirmTaskCommand(handlers: TaskConfirmHandlers): CommandDefinition<ConfirmTaskRequest, ConfirmTaskResult> {
  return {
    name: 'task.confirm',
    roles: MEMBERS,
    async execute(ctx, payload) {
      const task = await requireTask(ctx, ctx.target);
      requireAssignee(ctx, task);
      if (payload.type !== task.type) {
        throw new AppError(400, 'VALIDATION_FAILED', `This is a ${task.type} task; the confirmation is for ${payload.type}.`, [
          { path: 'type', message: `Expected ${task.type}.` },
        ]);
      }
      if (task.status === 'OPEN') throw transition('Start the task before confirming work.');
      if (task.status === 'EXCEPTION') throw transition('The task has an open exception. A manager must resume it first.');
      if (task.status !== 'IN_PROGRESS') throw transition(`The task is already ${task.status.toLowerCase()}.`);
      const handler = handlers[task.type];
      if (!handler) throw transition(`${task.type} tasks cannot be confirmed yet.`);
      if (!(await outboundStart(ctx,task))) return { outcome: 'HELD', result: { task: await requireTaskDto(ctx.manager,ctx.warehouse.id,task.id), movementIds: [], lotId: null } };
      const effects = await handler(ctx, task, payload);
      await afterOutboundConfirmation(ctx,task);
      // Dedicated picking (D-053): arrived stock completes held reservations; the SKU is planned again.
      await afterTaskConfirmation(ctx, task);
      return {
        outcome: 'APPLIED',
        result: { task: await requireTaskDto(ctx.manager, ctx.warehouse.id, task.id), movementIds: effects.movementIds, lotId: effects.lotId },
      };
    },
  };
}

// ---------------------------------------------------------------- exceptions on tasks

/**
 * The assignee (or a manager, as authorized) reports that the task cannot continue as planned:
 * an exception record with the observation, task → EXCEPTION. Claims stay in place until a manager
 * resumes the task or closes its remainder short; nothing physical changes.
 */
export const reportTaskExceptionCommand: CommandDefinition<ReportTaskExceptionRequest, Task> = {
  name: 'task.report-exception',
  roles: MEMBERS,
  reason: (payload) => payload.note,
  async execute(ctx, payload) {
    const task = await requireTask(ctx, ctx.target);
    if (ctx.actor.role !== 'MANAGER') requireAssignee(ctx, task);
    if (task.status !== 'IN_PROGRESS') throw transition('Only a task in progress can report an exception.');
    await createException(ctx, {
      type: 'TASK_DISCREPANCY',
      taskId: task.id,
      balanceId: task.sourceBalanceId,
      inboundOrderId: await inboundOrderIdOfTask(ctx, task),
      observed: { note: payload.note, observedQuantity: payload.observedQuantity, reportedByRole: ctx.actor.role, remaining: remainingOf(task) },
    });
    await ctx.manager.query(
      `UPDATE wms.tasks SET status = 'EXCEPTION', version = version + 1, updated_at = $3 WHERE warehouse_id = $1 AND id = $2`,
      [ctx.warehouse.id, task.id, ctx.now],
    );
    await outboundReport(ctx,task);
    await auditTask(ctx, 'task.report-exception', task, { ...task, status: 'EXCEPTION' }, { note: payload.note });
    return { outcome: 'APPLIED', result: await requireTaskDto(ctx.manager, ctx.warehouse.id, task.id) };
  },
};

/**
 * Manager: the reported outcome of the remainder is known (for example short delivery, or the
 * goods stay at the source), so the remainder is closed short: task COMPLETED, its claims
 * released, its open discrepancies resolved; for a receipt task the line's closed-short counter
 * grows by the same amount. No physical change.
 */
export const closeShortTaskCommand: CommandDefinition<{ reason: string }, Task> = {
  name: 'task.close-short',
  roles: MANAGER,
  reason: (payload) => payload.reason,
  async execute(ctx, payload) {
    const task = await requireTask(ctx, ctx.target);
    if (await taskOrder(ctx,task)) throw invalid('Verify the outbound remainder through order task reconciliation.');
    if (task.status === 'OPEN') throw transition('The task has not started: cancel it instead.');
    if (task.status === 'IN_PROGRESS') throw transition('The remainder outcome is not verified: the assignee must report an exception first.');
    if (task.status !== 'EXCEPTION') throw transition(`The task is already ${task.status.toLowerCase()}.`);
    const remainder = await closeTaskRemainder(ctx, task, { outcome: 'CLOSE_SHORT', reason: payload.reason });
    await auditTask(ctx, 'task.close-short', task, { ...task, status: 'COMPLETED', closedShort: task.closedShort + remainder }, { reason: payload.reason });
    return { outcome: 'APPLIED', result: await requireTaskDto(ctx.manager, ctx.warehouse.id, task.id) };
  },
};

/**
 * Closes the remainder of a started task (EXCEPTION): COMPLETED with closed_short += remaining,
 * open discrepancies resolved, and the receipt line's counter for a RECEIPT task. Returns the
 * quantity closed. Shared by `task.close-short` and closing an inbound expectation.
 */
export async function closeTaskRemainder(ctx: CommandContext, task: TaskRecord, resolution: Record<string, unknown>): Promise<number> {
  const remainder = remainingOf(task);
  await ctx.manager.query(
    `UPDATE wms.tasks SET closed_short = closed_short + $3, status = 'COMPLETED', version = version + 1, updated_at = $4
      WHERE warehouse_id = $1 AND id = $2`,
    [ctx.warehouse.id, task.id, remainder, ctx.now],
  );
  if (task.type === 'RECEIPT' && task.inboundLineId && remainder > 0) await closeLineRemainder(ctx, task.inboundLineId, remainder);
  await resolveTaskDiscrepancies(ctx, task.id, { ...resolution, closedShort: remainder });
  return remainder;
}

// ---------------------------------------------------------------- exception resolution

/**
 * Manager resolution of an exception. TASK_DISCREPANCY → RESUME: the task returns to IN_PROGRESS
 * once it has no other open discrepancy. UNEXPECTED_GOODS → ACKNOWLEDGED: reviewed; accepted goods
 * stay restricted until removed (BP-15). UNIDENTIFIED_GOODS resolve themselves once every unit is
 * identified or removed, and cannot be resolved while custody remains.
 */
export const resolveExceptionCommand: CommandDefinition<ResolveExceptionRequest, WarehouseException> = {
  name: 'exception.resolve',
  roles: MANAGER,
  reason: (payload) => payload.reason,
  async execute(ctx, payload) {
    const exception = await requireException(ctx, ctx.target);
    if (exception.status !== 'OPEN') throw transition('The exception is already resolved.');
    const invalidOutcome = (allowed: string) =>
      new AppError(400, 'VALIDATION_FAILED', `A ${exception.type} exception is resolved with ${allowed}.`, [
        { path: 'outcome', message: `Use ${allowed}.` },
      ]);

    switch (exception.type) {
      case 'TASK_DISCREPANCY': {
        if (exception.taskId && await taskOrder(ctx, await requireTask(ctx,exception.taskId))) throw invalid('Resolve outbound discrepancies through order task reconciliation.');
        if (payload.outcome !== 'RESUME') throw invalidOutcome('RESUME (or close the task short)');
        await resolveException(ctx, exception.id, { outcome: 'RESUME', reason: payload.reason });
        if (exception.taskId) {
          const task = await requireTask(ctx, exception.taskId);
          const [others] = await ctx.manager.query<{ n: number }[]>(
            `SELECT count(*)::int AS n FROM wms.exceptions
              WHERE warehouse_id = $1 AND task_id = $2 AND status = 'OPEN' AND type = 'TASK_DISCREPANCY'`,
            [ctx.warehouse.id, task.id],
          );
          if (task.status === 'EXCEPTION' && (others?.n ?? 0) === 0) {
            await ctx.manager.query(
              `UPDATE wms.tasks SET status = 'IN_PROGRESS', version = version + 1, updated_at = $3 WHERE warehouse_id = $1 AND id = $2`,
              [ctx.warehouse.id, task.id, ctx.now],
            );
            await auditTask(ctx, 'task.resume', task, { ...task, status: 'IN_PROGRESS' }, { reason: payload.reason });
          }
        }
        break;
      }
      case 'UNEXPECTED_GOODS':
        if (payload.outcome !== 'ACKNOWLEDGED') throw invalidOutcome('ACKNOWLEDGED');
        await resolveException(ctx, exception.id, { outcome: 'ACKNOWLEDGED', reason: payload.reason });
        break;
      case 'UNIDENTIFIED_GOODS':
        if ((exception.unidentifiedRemaining ?? 0) > 0) {
          throw transition(`${exception.unidentifiedRemaining} unidentified units remain: identify or remove them first.`, {
            remaining: exception.unidentifiedRemaining,
          });
        }
        await resolveException(ctx, exception.id, { outcome: payload.outcome, reason: payload.reason });
        break;
      default:
        throw transition(`${exception.type} exceptions are resolved by their own workflow.`);
    }
    return { outcome: 'APPLIED', result: await requireExceptionDto(ctx.manager, ctx.warehouse.id, exception.id) };
  },
};
