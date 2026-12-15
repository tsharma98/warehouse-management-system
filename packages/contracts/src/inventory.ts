import { z } from 'zod';
import { pageQuerySchema, pageSchema } from './catalog.js';
import { isoDateSchema } from './common.js';

/** Physical condition of a balance (ARCHITECTURE §2). Only ACCEPTED stock can be eligible. */
export const stockConditionSchema = z.enum(['PENDING_QC', 'ACCEPTED', 'QC_HOLD', 'REJECTED', 'DAMAGED', 'RESTRICTED']);
export type StockCondition = z.infer<typeof stockConditionSchema>;
/** Conditions that keep stock accountable but unusable until an authorized workflow changes them. */
export const RESTRICTED_CONDITIONS = ['QC_HOLD', 'REJECTED', 'DAMAGED', 'RESTRICTED'] as const satisfies StockCondition[];

/**
 * Ledger movement types. External intake has only a destination, external removal only a source,
 * internal moves both (same lot). Internal moves never change total physical stock (INV-02, INV-09).
 */
export const EXTERNAL_IN_MOVEMENTS = ['RECEIPT', 'ADJUSTMENT_GAIN', 'IDENTIFICATION'] as const;
export const EXTERNAL_OUT_MOVEMENTS = ['DISPATCH', 'ADJUSTMENT_LOSS', 'REMOVAL'] as const;
export const INTERNAL_MOVEMENTS = ['QC', 'PUTAWAY', 'PICK', 'STAGE', 'RECOVERY', 'RESTRICTION', 'REPLENISHMENT'] as const;
export const movementTypeSchema = z.enum([...EXTERNAL_IN_MOVEMENTS, ...EXTERNAL_OUT_MOVEMENTS, ...INTERNAL_MOVEMENTS]);
export type MovementType = z.infer<typeof movementTypeSchema>;
export type ExternalInMovement = (typeof EXTERNAL_IN_MOVEMENTS)[number];
export type ExternalOutMovement = (typeof EXTERNAL_OUT_MOVEMENTS)[number];
export type InternalMovement = (typeof INTERNAL_MOVEMENTS)[number];

/** Task types and statuses (ARCHITECTURE §3). OPEN, IN_PROGRESS and EXCEPTION retain claims. */
export const taskTypeSchema = z.enum(['RECEIPT', 'QC', 'PUTAWAY', 'PICK', 'PACK', 'STAGE', 'DISPATCH', 'RECOVERY', 'REPLENISHMENT']);
export type TaskType = z.infer<typeof taskTypeSchema>;
export const taskStatusSchema = z.enum(['OPEN', 'IN_PROGRESS', 'EXCEPTION', 'COMPLETED', 'CANCELLED']);
export type TaskStatus = z.infer<typeof taskStatusSchema>;
export const CLAIMING_TASK_STATUSES = ['OPEN', 'IN_PROGRESS', 'EXCEPTION'] as const satisfies TaskStatus[];

/** Commitment buckets: Q = S + F + D + H + R (D-020). */
export const commitmentBucketSchema = z.enum(['S', 'F', 'D', 'H', 'R']);
export type CommitmentBucket = z.infer<typeof commitmentBucketSchema>;

/**
 * Why a balance is not eligible for new allocation (ARCHITECTURE §2 "Receipt layers and custody";
 * D-035: LOCATION_BLOCKED, and MISSING_METADATA for an adjustment layer of an expiry-controlled SKU
 * recorded without its verified mandatory metadata).
 */
export const ineligibilityReasonSchema = z.enum([
  'NOT_ACCEPTED',
  'NOT_STORAGE',
  'LOCATION_INACTIVE',
  'LOCATION_BLOCKED',
  'INCOMPATIBLE_LOCATION',
  'COMMITTED_CUSTODY',
  'EXPIRED',
  'FROZEN',
  'MISSING_METADATA',
]);
export type IneligibilityReason = z.infer<typeof ineligibilityReasonSchema>;

/**
 * Provenance of a receipt layer (D-035): an actual receipt event, converted unidentified goods
 * (original arrival time kept) or an authorized positive adjustment (actual discovery time kept;
 * receipt age may be unknown, never invented).
 */
export const lotOriginSchema = z.enum(['RECEIPT', 'IDENTIFICATION', 'ADJUSTMENT']);
export type LotOrigin = z.infer<typeof lotOriginSchema>;

// ------------------------------------------------------------------ summary (FR-005)
const quantitiesByCondition = z.object(
  Object.fromEntries(stockConditionSchema.options.map((condition) => [condition, z.int()])) as Record<
    StockCondition,
    z.ZodInt
  >,
);

/**
 * Per-SKU stock position on the warehouse's current business date. Derived on read; nothing is
 * written (expired backing is reported, not converted).
 * - physical: all recorded custody of the SKU (every condition, storage and fulfilment).
 * - restricted: QC_HOLD + REJECTED + DAMAGED + RESTRICTED. PENDING_QC is listed separately.
 * - eligible: ACCEPTED, uncommitted, active unblocked compatible STORAGE, unexpired, not frozen,
 *   mandatory metadata present.
 * - reserved: S of all commitments; reservedIneligible: the part of S whose source balance is no
 *   longer eligible (expired, frozen, ...), awaiting revalidation by the next command.
 * - available: Σ over eligible balances of max(0, quantity − S − independent active source claims).
 * - fulfilmentCustody: F (picked/packed/staged custody); fulfilmentCustodyExpired: F custody of
 *   expired lots, which is physical but not valid backing.
 * - deficit: D. expired: physical units whose expiry ≤ business date. frozen: physical units in
 *   balances referenced by an open exception.
 */
export const skuStockSchema = z.object({
  skuId: z.uuid(),
  skuCode: z.string(),
  skuName: z.string(),
  expiryTracked: z.boolean(),
  physical: z.int(),
  byCondition: quantitiesByCondition,
  restricted: z.int(),
  eligible: z.int(),
  reserved: z.int(),
  reservedIneligible: z.int(),
  available: z.int(),
  fulfilmentCustody: z.int(),
  fulfilmentCustodyExpired: z.int(),
  deficit: z.int(),
  expired: z.int(),
  frozen: z.int(),
});
export type SkuStock = z.infer<typeof skuStockSchema>;

export const inventorySummaryQuerySchema = z.object({ skuId: z.uuid().optional() });

/** Unidentified accepted goods: quantity-bearing exception custody, never eligible (BP-14). */
export const unidentifiedCustodySchema = z.object({ units: z.int(), exceptions: z.int() });

export const inventorySummarySchema = z.object({
  businessDate: isoDateSchema,
  skus: z.array(skuStockSchema),
  unidentified: unidentifiedCustodySchema,
});
export type InventorySummary = z.infer<typeof inventorySummarySchema>;

// ------------------------------------------------------------------ balances
export const balanceSchema = z.object({
  id: z.uuid(),
  locationId: z.uuid(),
  locationCode: z.string(),
  locationType: z.string(),
  lotId: z.uuid(),
  skuId: z.uuid(),
  skuCode: z.string(),
  batchCode: z.string().nullable(),
  expiryDate: isoDateSchema.nullable(),
  /** Null only for an ADJUSTMENT layer whose receipt age is unknown. */
  receivedAt: z.iso.datetime().nullable(),
  condition: stockConditionSchema,
  commitmentId: z.uuid().nullable(),
  quantity: z.int(),
  /** S of commitments backed by this balance. */
  reserved: z.int(),
  /** Remaining quantity of active independent source claims (tasks other than PICK). */
  claimed: z.int(),
  /** max(0, quantity − reserved − claimed) when eligible, else 0. */
  available: z.int(),
  eligible: z.boolean(),
  ineligibleReasons: z.array(ineligibilityReasonSchema),
  version: z.int(),
});
export type Balance = z.infer<typeof balanceSchema>;

const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');

export const balanceListQuerySchema = pageQuerySchema.extend({
  skuId: z.uuid().optional(),
  locationId: z.uuid().optional(),
  lotId: z.uuid().optional(),
  condition: stockConditionSchema.optional(),
  /** Zero rows are retained for identity; hidden unless asked for. */
  includeEmpty: booleanQuery.optional(),
});
export const balanceListSchema = z.object({ businessDate: isoDateSchema, items: z.array(balanceSchema), page: pageSchema });
export type BalanceList = z.infer<typeof balanceListSchema>;

// ------------------------------------------------------------------ movements (ledger)
const movementEndpointSchema = z.object({
  balanceId: z.uuid(),
  locationId: z.uuid(),
  locationCode: z.string(),
  condition: stockConditionSchema,
  commitmentId: z.uuid().nullable(),
});

export const movementSchema = z.object({
  id: z.uuid(),
  type: movementTypeSchema,
  quantity: z.int(),
  lotId: z.uuid(),
  skuId: z.uuid(),
  skuCode: z.string(),
  batchCode: z.string().nullable(),
  expiryDate: isoDateSchema.nullable(),
  source: movementEndpointSchema.nullable(),
  destination: movementEndpointSchema.nullable(),
  taskId: z.uuid().nullable(),
  exceptionId: z.uuid().nullable(),
  unitCostSnapshot: z.string().nullable(),
  operationId: z.uuid(),
  command: z.string(),
  reason: z.string().nullable(),
  actor: z.object({ userId: z.uuid(), displayName: z.string() }),
  createdAt: z.iso.datetime(),
});
export type Movement = z.infer<typeof movementSchema>;

export const movementListQuerySchema = pageQuerySchema.extend({
  skuId: z.uuid().optional(),
  locationId: z.uuid().optional(),
  lotId: z.uuid().optional(),
  type: movementTypeSchema.optional(),
});
export const movementListSchema = z.object({ items: z.array(movementSchema), page: pageSchema });
export type MovementList = z.infer<typeof movementListSchema>;

// ------------------------------------------------------------------ receipt layers
export const lotSchema = z.object({
  id: z.uuid(),
  skuId: z.uuid(),
  skuCode: z.string(),
  origin: lotOriginSchema,
  batchCode: z.string().nullable(),
  expiryDate: isoDateSchema.nullable(),
  /** Null only for an ADJUSTMENT layer whose receipt age is unknown. */
  receivedAt: z.iso.datetime().nullable(),
  /** When an ADJUSTMENT layer's goods were actually found; null for other origins. */
  discoveredAt: z.iso.datetime().nullable(),
  inboundLineId: z.uuid().nullable(),
  provenanceExceptionId: z.uuid().nullable(),
  physical: z.int(),
  expired: z.boolean(),
});
export type Lot = z.infer<typeof lotSchema>;

export const lotListQuerySchema = pageQuerySchema.extend({ skuId: z.uuid().optional() });
export const lotListSchema = z.object({ businessDate: isoDateSchema, items: z.array(lotSchema), page: pageSchema });
export type LotList = z.infer<typeof lotListSchema>;
