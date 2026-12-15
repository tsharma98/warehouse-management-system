import { z } from 'zod';
import { batchCodeSchema, pageQuerySchema, pageSchema, positiveQuantitySchema } from './catalog.js';
import { isoDateSchema } from './common.js';
import { roleSchema } from './auth.js';
import { stockConditionSchema, taskStatusSchema, taskTypeSchema } from './inventory.js';

/**
 * Tasks and exceptions (ARCHITECTURE §3, D-021, D-022; INBOUND). A task's remaining quantity
 * (planned − confirmed − closed short) is its claim while OPEN, IN_PROGRESS or EXCEPTION. Physical
 * work needs an explicit start by the current assignee; every confirmation goes through one path,
 * `POST /tasks/:taskId/confirm`, and carries the codes the worker actually scanned or typed, which
 * the server resolves and compares (AT-17). No role bypasses assignment (BP-18, BP-20).
 */

/** A raw scan or typed code; the server trims and upper-cases it before resolving it. */
export const scanSchema = z.string().trim().min(1).max(64);
/** A stated reason or note, recorded with the operation and in the audit trail. */
export const reasonSchema = z.string().trim().min(1).max(500);
const nonNegativeQuantity = z.int().min(0).max(2_147_483_647);

/** Statuses whose remaining quantity still claims source stock and destination capacity. */
export const ACTIVE_TASK_STATUSES = ['OPEN', 'IN_PROGRESS', 'EXCEPTION'] as const;

// ------------------------------------------------------------------ task DTO
export const taskSchema = z.object({
  id: z.uuid(),
  type: taskTypeSchema,
  status: taskStatusSchema,
  assignee: z.object({ userId: z.uuid(), displayName: z.string() }).nullable(),
  sku: z
    .object({ id: z.uuid(), code: z.string(), name: z.string(), batchTracked: z.boolean(), expiryTracked: z.boolean() })
    .nullable(),
  /** The receipt layer moved by QC and putaway tasks (null for receipt tasks: layers are created on receipt). */
  lot: z.object({ id: z.uuid(), batchCode: z.string().nullable(), expiryDate: isoDateSchema.nullable() }).nullable(),
  source: z
    .object({
      balanceId: z.uuid(),
      locationId: z.uuid(),
      locationCode: z.string(),
      condition: stockConditionSchema,
      quantity: z.int(),
    })
    .nullable(),
  destination: z.object({ locationId: z.uuid(), locationCode: z.string() }).nullable(),
  /** The inbound expectation the task belongs to (receipt line, or the line of the received layer). */
  inbound: z
    .object({
      orderId: z.uuid(),
      orderCode: z.string(),
      lineId: z.uuid(),
      expected: z.int(),
      received: z.int(),
      closedShort: z.int(),
    })
    .nullable(),
  /** Replenishment work (experimental, D-051): the policy, why it was planned and the planning evidence. */
  replenishment: z.object({ policyId: z.uuid(), trigger: z.enum(['MIN_MAX', 'DEMAND', 'MIN_MAX_AND_DEMAND']), basis: z.record(z.string(), z.unknown()) }).nullable().optional(),
  outbound: z.object({ orderId: z.uuid(), orderCode: z.string(), packageCode: z.string().nullable(), packageStatus: z.string().nullable(), recoveryPurpose: z.string().nullable(), recoveryCondition: z.string().nullable().optional(), lifecycle: z.string().optional(), holdReason: z.string().nullable().optional(), stopAcknowledged: z.boolean().optional() }).nullable().optional(),
  planned: z.int(),
  confirmed: z.int(),
  closedShort: z.int(),
  remaining: z.int(),
  startedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** The open discrepancy that put the task in EXCEPTION, if any. */
  openException: z.object({ id: z.uuid(), note: z.string().nullable(), createdAt: z.iso.datetime() }).nullable(),
  version: z.int(),
});
export type Task = z.infer<typeof taskSchema>;

const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');

export const taskListQuerySchema = pageQuerySchema.extend({
  /** ACTIVE = OPEN, IN_PROGRESS or EXCEPTION. */
  status: z.union([taskStatusSchema, z.literal('ACTIVE')]).optional(),
  type: taskTypeSchema.optional(),
  /** Managers may filter by assignee; a worker always sees only their own tasks. */
  assigneeUserId: z.uuid().optional(),
  mine: booleanQuery.optional(),
  inboundOrderId: z.uuid().optional(),
});
export type TaskListQuery = z.infer<typeof taskListQuerySchema>;
export const taskListSchema = z.object({ items: z.array(taskSchema), page: pageSchema });
export type TaskList = z.infer<typeof taskListSchema>;

export const assigneeSchema = z.object({ userId: z.uuid(), displayName: z.string(), role: roleSchema });
export type Assignee = z.infer<typeof assigneeSchema>;
export const assigneeListSchema = z.object({ items: z.array(assigneeSchema) });

// ------------------------------------------------------------------ task commands
/** Manager: assign or unassign an unstarted task (BP-19: started work is reconciled first). */
export const assignTaskSchema = z.strictObject({ assigneeUserId: z.uuid().nullable() });
export type AssignTaskRequest = z.infer<typeof assignTaskSchema>;
export const startTaskSchema = z.strictObject({});
/** Manager: cancel an unstarted task, releasing its claims. */
export const cancelTaskSchema = z.strictObject({ reason: reasonSchema });
/** Manager: close the remainder of a task in EXCEPTION (its outcome was reported), releasing the claims. */
export const closeShortTaskSchema = z.strictObject({ reason: reasonSchema });
/** Assignee (or a manager): the task cannot continue as planned. Claims are retained. */
export const reportTaskExceptionSchema = z.strictObject({
  note: reasonSchema,
  observedQuantity: nonNegativeQuantity.nullable(),
});
export type ReportTaskExceptionRequest = z.infer<typeof reportTaskExceptionSchema>;

/** Receive goods of the line: the receiving location, the item and the observed tracking data. */
export const confirmReceiptSchema = z.strictObject({
  type: z.literal('RECEIPT'),
  quantity: positiveQuantitySchema,
  locationScan: scanSchema,
  skuScan: scanSchema,
  batchCode: batchCodeSchema.nullable(),
  expiryDate: isoDateSchema.nullable(),
});
/** Inspect units of the source balance in place: accepted, held and rejected quantities (FR-003). */
export const confirmQcSchema = z.strictObject({
  type: z.literal('QC'),
  locationScan: scanSchema,
  skuScan: scanSchema,
  batchScan: scanSchema.nullable(),
  accepted: nonNegativeQuantity,
  held: nonNegativeQuantity,
  rejected: nonNegativeQuantity,
});
/** Move units from the source to the directed storage destination (FR-004). */
export const confirmPutawaySchema = z.strictObject({
  type: z.literal('PUTAWAY'),
  quantity: positiveQuantitySchema,
  sourceLocationScan: scanSchema,
  skuScan: scanSchema,
  batchScan: scanSchema.nullable(),
  destinationLocationScan: scanSchema,
});
export const confirmPickSchema = confirmPutawaySchema.extend({ type: z.literal('PICK') });
/** Move units from the reserve source to the pick face (experimental replenishment, D-051). */
export const confirmReplenishmentSchema = confirmPutawaySchema.extend({ type: z.literal('REPLENISHMENT') });
export const confirmStageSchema = confirmPutawaySchema.extend({ type: z.literal('STAGE'), packageScan: scanSchema });
export const confirmRecoverySchema = confirmPutawaySchema.extend({ type: z.literal('RECOVERY'), condition: z.enum(['ACCEPTED','RESTRICTED','DAMAGED','REJECTED']), expiryDate: isoDateSchema.nullable() });
export const contentScanSchema = z.strictObject({ balanceId: z.uuid(), quantity: positiveQuantitySchema, skuScan: scanSchema, batchScan: scanSchema.nullable() });
export const confirmPackageSchema = z.strictObject({ type: z.enum(['PACK','DISPATCH']), packageScan: scanSchema, locationScan: scanSchema, destinationLocationScan: scanSchema.nullable(), contents: z.array(contentScanSchema).min(1).max(1000) });
export const confirmTaskSchema = z.discriminatedUnion('type', [confirmReceiptSchema, confirmQcSchema, confirmPutawaySchema, confirmPickSchema, confirmStageSchema, confirmRecoverySchema, confirmPackageSchema, confirmReplenishmentSchema]);
export type ConfirmTaskRequest = z.infer<typeof confirmTaskSchema>;
export type ConfirmReceiptRequest = z.infer<typeof confirmReceiptSchema>;
export type ConfirmQcRequest = z.infer<typeof confirmQcSchema>;
export type ConfirmPutawayRequest = z.infer<typeof confirmPutawaySchema>;
export type ConfirmReplenishmentRequest = z.infer<typeof confirmReplenishmentSchema>;

/** Result of `task.confirm`: the task afterwards and the ledger effects of this confirmation. */
export const confirmTaskResultSchema = z.object({
  task: taskSchema,
  movementIds: z.array(z.uuid()),
  lotId: z.uuid().nullable(),
});
export type ConfirmTaskResult = z.infer<typeof confirmTaskResultSchema>;

// ------------------------------------------------------------------ exceptions
/**
 * Exception labels created by INBOUND: a task discrepancy, unexpected goods (not accepted, or
 * accepted into restricted custody, BP-12/13) and unidentified goods held as exception custody
 * (BP-14). Other slices add their own labels.
 */
export const inboundExceptionTypeSchema = z.enum(['TASK_DISCREPANCY', 'UNEXPECTED_GOODS', 'UNIDENTIFIED_GOODS']);
export type InboundExceptionType = z.infer<typeof inboundExceptionTypeSchema>;

export const exceptionSchema = z.object({
  id: z.uuid(),
  type: z.string(),
  status: z.enum(['OPEN', 'RESOLVED']),
  task: z.object({ id: z.uuid(), type: taskTypeSchema, status: taskStatusSchema }).nullable(),
  inboundOrder: z.object({ id: z.uuid(), code: z.string() }).nullable(),
  outboundOrder: z.object({ id: z.uuid(), code: z.string() }).nullable().optional(),
  location: z.object({ id: z.uuid(), code: z.string() }).nullable(),
  /** Restricted custody created with the report (accepted unexpected goods of a known SKU). */
  balance: z
    .object({ id: z.uuid(), skuCode: z.string(), condition: stockConditionSchema, quantity: z.int(), locationCode: z.string() })
    .nullable(),
  observed: z.record(z.string(), z.unknown()).nullable(),
  /** Unidentified custody: observed quantity, identified, removed and still unidentified (BP-14). */
  unidentified: z.object({ quantity: z.int(), identified: z.int(), removed: z.int(), remaining: z.int() }).nullable(),
  arrivalAt: z.iso.datetime().nullable(),
  resolution: z.record(z.string(), z.unknown()).nullable(),
  resolvedBy: z.object({ userId: z.uuid(), displayName: z.string() }).nullable(),
  resolvedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  version: z.int(),
});
export type WarehouseException = z.infer<typeof exceptionSchema>;

export const exceptionListQuerySchema = pageQuerySchema.extend({
  status: z.enum(['OPEN', 'RESOLVED']).optional(),
  type: z.string().regex(/^[A-Z][A-Z0-9_]{2,39}$/).optional(),
  inboundOrderId: z.uuid().optional(),
});
export const exceptionListSchema = z.object({ items: z.array(exceptionSchema), page: pageSchema });
export type ExceptionList = z.infer<typeof exceptionListSchema>;

/**
 * Manager resolution. RESUME: a task discrepancy is cleared and the assignee continues (task back
 * to IN_PROGRESS). ACKNOWLEDGED: an unexpected-goods report is reviewed; any accepted goods stay in
 * restricted custody until removed (never automatically eligible, BP-15). Closing a task's
 * remainder is `task.close-short`; unidentified goods resolve once identified or removed.
 */
export const resolveExceptionSchema = z.strictObject({
  outcome: z.enum(['RESUME', 'ACKNOWLEDGED']),
  reason: reasonSchema,
});
export type ResolveExceptionRequest = z.infer<typeof resolveExceptionSchema>;
