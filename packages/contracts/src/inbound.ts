import { z } from 'zod';
import { batchCodeSchema, pageQuerySchema, pageSchema, positiveQuantitySchema, scanIdentifierSchema } from './catalog.js';
import { isoDateSchema } from './common.js';
import { errorCodeSchema } from './errors.js';
import { stockConditionSchema } from './inventory.js';
import { exceptionSchema, reasonSchema, scanSchema, taskSchema } from './tasks.js';

/**
 * Inbound (FR-002–FR-004; ARCHITECTURE §3; BP-11–BP-15). A manager records an expectation: a
 * receiving location and one line per SKU, each with one receipt task. Receipt progress is derived
 * from expected, received and closed-short quantities; CLOSED is explicit. QC and putaway progress
 * are independent tasks on the received stock.
 */

/** Expectation reference such as a purchase-order number: upper-case, unique per warehouse. */
export const inboundOrderCodeSchema = scanIdentifierSchema;

export const createInboundOrderSchema = z
  .strictObject({
    code: inboundOrderCodeSchema,
    expectedDate: isoDateSchema,
    receivingLocationId: z.uuid(),
    lines: z
      .array(z.strictObject({ skuId: z.uuid(), expectedQuantity: positiveQuantitySchema }))
      .min(1)
      .max(100),
    /** Optional assignee of every receipt task; tasks can also be assigned later. */
    receiptAssigneeUserId: z.uuid().nullable(),
  })
  .refine((order) => new Set(order.lines.map((line) => line.skuId)).size === order.lines.length, {
    message: 'Each SKU may appear on only one line.',
    path: ['lines'],
  });
export type CreateInboundOrderRequest = z.infer<typeof createInboundOrderSchema>;

/** Derived receipt progress; only CLOSED is stored. */
export const inboundOrderStatusSchema = z.enum(['EXPECTED', 'RECEIVING', 'RECEIVED', 'CLOSED']);
export type InboundOrderStatus = z.infer<typeof inboundOrderStatusSchema>;

export const inboundOrderSummarySchema = z.object({
  id: z.uuid(),
  code: z.string(),
  expectedDate: isoDateSchema,
  receivingLocation: z.object({ id: z.uuid(), code: z.string() }),
  status: inboundOrderStatusSchema,
  lineCount: z.int(),
  expected: z.int(),
  received: z.int(),
  closedShort: z.int(),
  remaining: z.int(),
  openExceptions: z.int(),
  createdAt: z.iso.datetime(),
  closedAt: z.iso.datetime().nullable(),
  version: z.int(),
});
export type InboundOrderSummary = z.infer<typeof inboundOrderSummarySchema>;

export const inboundLineSchema = z.object({
  id: z.uuid(),
  lineNo: z.int(),
  sku: z.object({ id: z.uuid(), code: z.string(), name: z.string(), batchTracked: z.boolean(), expiryTracked: z.boolean() }),
  expected: z.int(),
  received: z.int(),
  closedShort: z.int(),
  remaining: z.int(),
  receiptTaskId: z.uuid(),
});
export type InboundLine = z.infer<typeof inboundLineSchema>;

/** A receipt layer created against a line: one per receipt event, never merged (D-019). */
export const inboundReceiptSchema = z.object({
  lotId: z.uuid(),
  lineId: z.uuid(),
  skuCode: z.string(),
  batchCode: z.string().nullable(),
  expiryDate: isoDateSchema.nullable(),
  receivedAt: z.iso.datetime(),
  quantity: z.int(),
});

/** Current custody of the received goods (and of restricted unexpected goods reported on the order). */
export const inboundStockSchema = z.object({
  balanceId: z.uuid(),
  lotId: z.uuid(),
  skuId: z.uuid(),
  skuCode: z.string(),
  batchCode: z.string().nullable(),
  expiryDate: isoDateSchema.nullable(),
  locationId: z.uuid(),
  locationCode: z.string(),
  locationType: z.string(),
  condition: stockConditionSchema,
  quantity: z.int(),
  /** Remaining quantity of active tasks taking from this balance (QC, putaway). */
  claimed: z.int(),
  /** Received as unexpected goods (BP-13): restricted, outside the expected line counters. */
  unexpected: z.boolean(),
});
export type InboundStock = z.infer<typeof inboundStockSchema>;

export const inboundOrderDetailSchema = inboundOrderSummarySchema.extend({
  lines: z.array(inboundLineSchema),
  receipts: z.array(inboundReceiptSchema),
  stock: z.array(inboundStockSchema),
  tasks: z.array(taskSchema),
  exceptions: z.array(exceptionSchema),
});
export type InboundOrderDetail = z.infer<typeof inboundOrderDetailSchema>;

export const inboundOrderListQuerySchema = pageQuerySchema.extend({
  state: z.enum(['OPEN', 'CLOSED']).optional(),
  q: z.string().trim().max(64).optional(),
});
export const inboundOrderListSchema = z.object({ items: z.array(inboundOrderSummarySchema), page: pageSchema });
export type InboundOrderList = z.infer<typeof inboundOrderListSchema>;

/**
 * Close the expectation. Remainders of unstarted receipt tasks and of receipt tasks whose outcome
 * was reported (EXCEPTION) are closed short; a receipt still in progress must report first. A
 * reason is required when anything is closed short. No physical change.
 */
export const closeInboundOrderSchema = z.strictObject({ reason: reasonSchema.nullable() });
export type CloseInboundOrderRequest = z.infer<typeof closeInboundOrderSchema>;

/**
 * Unexpected goods found with the delivery (BP-12–BP-14), reported by a manager or by a worker
 * who has started a receipt task of the order:
 * - NOT_ACCEPTED: a discrepancy record only; inventory does not change.
 * - ACCEPTED: a catalogued SKU taken into custody as a separate RESTRICTED receipt layer at the
 *   receiving location; expected quantities are not increased.
 * - UNIDENTIFIED: goods that match no catalogued SKU, held as restricted exception custody with
 *   the observed identifiers until a manager identifies or removes them.
 */
export const reportUnexpectedGoodsSchema = z.discriminatedUnion('disposition', [
  z.strictObject({
    disposition: z.literal('NOT_ACCEPTED'),
    quantity: positiveQuantitySchema,
    skuScan: scanSchema.nullable(),
    description: reasonSchema,
  }),
  z.strictObject({
    disposition: z.literal('ACCEPTED'),
    quantity: positiveQuantitySchema,
    skuScan: scanSchema,
    batchCode: batchCodeSchema.nullable(),
    expiryDate: isoDateSchema.nullable(),
    note: reasonSchema.nullable(),
  }),
  z.strictObject({
    disposition: z.literal('UNIDENTIFIED'),
    quantity: positiveQuantitySchema,
    identifiers: z.array(scanIdentifierSchema).max(10),
    description: reasonSchema,
  }),
]);
export type ReportUnexpectedGoodsRequest = z.infer<typeof reportUnexpectedGoodsSchema>;

// ------------------------------------------------------------------ manager task creation
/** QC of PENDING_QC or QC_HOLD stock (hold release is a new inspection). */
export const createQcTaskSchema = z.strictObject({
  sourceBalanceId: z.uuid(),
  quantity: positiveQuantitySchema,
  assigneeUserId: z.uuid().nullable(),
});
export type CreateQcTaskRequest = z.infer<typeof createQcTaskSchema>;

/** Directed putaway of accepted inbound stock to a STORAGE location; claims destination capacity. */
export const createPutawayTaskSchema = z.strictObject({
  sourceBalanceId: z.uuid(),
  destinationLocationId: z.uuid(),
  quantity: positiveQuantitySchema,
  assigneeUserId: z.uuid().nullable(),
});
export type CreatePutawayTaskRequest = z.infer<typeof createPutawayTaskSchema>;

export const putawayDestinationQuerySchema = z.object({
  balanceId: z.uuid(),
  quantity: z.coerce.number().int().min(1).max(2_147_483_647),
});
/** Each active STORAGE location evaluated with the placement rules a new putaway task must pass. */
export const putawayDestinationSchema = z.object({
  locationId: z.uuid(),
  locationCode: z.string(),
  zoneCode: z.string(),
  accepted: z.boolean(),
  /** Why a new claim would be refused (the error a putaway-task creation would return). */
  refusal: z.object({ code: errorCodeSchema, message: z.string() }).nullable(),
  effectiveUnits: z.int(),
  unitCapacity: z.int().nullable(),
});
export const putawayDestinationListSchema = z.object({ items: z.array(putawayDestinationSchema) });
export type PutawayDestination = z.infer<typeof putawayDestinationSchema>;

// ------------------------------------------------------------------ disposition and unknown goods
/** Manager-authorized verified removal of REJECTED or RESTRICTED stock (FR-003, BP-15). */
export const removeStockSchema = z.strictObject({ quantity: positiveQuantitySchema, reason: reasonSchema });
export type RemoveStockRequest = z.infer<typeof removeStockSchema>;

/** Manager identification of unidentified goods (BP-14): full BP-11 tracking metadata. */
export const identifyGoodsSchema = z.strictObject({
  skuId: z.uuid(),
  batchCode: batchCodeSchema.nullable(),
  expiryDate: isoDateSchema.nullable(),
  quantity: positiveQuantitySchema,
});
export type IdentifyGoodsRequest = z.infer<typeof identifyGoodsSchema>;

/** Manager-authorized verified removal of unidentified goods. */
export const removeUnidentifiedSchema = z.strictObject({ quantity: positiveQuantitySchema, reason: reasonSchema });
export type RemoveUnidentifiedRequest = z.infer<typeof removeUnidentifiedSchema>;
