import { z } from 'zod';
import { taskSchema } from './tasks.js';

/**
 * Dedicated picking and replenishment (experimental extension on `claude/replenishment`, D-050–D-054;
 * not part of the assessment submission).
 *
 * - DIRECT picking (default): orders are allocated from any eligible storage, as in the assessment.
 * - DEDICATED picking: SKUs with at least one enabled policy are allocated only from forward-pick
 *   locations (pick faces); their reserve stock reaches orders only through REPLENISHMENT tasks.
 *   SKUs without an enabled policy keep direct picking.
 */
export const pickingStrategySchema = z.enum(['DIRECT', 'DEDICATED']);
export type PickingStrategy = z.infer<typeof pickingStrategySchema>;

export const replenishmentTriggerSchema = z.enum(['MIN_MAX', 'DEMAND', 'MIN_MAX_AND_DEMAND']);
export type ReplenishmentTrigger = z.infer<typeof replenishmentTriggerSchema>;

const quantity = z.int().min(0).max(2_147_483_647);
const positive = z.int().min(1).max(2_147_483_647);

export const replenishmentSettingsSchema = z.object({ pickingStrategy: pickingStrategySchema, version: z.int().positive() });
export type ReplenishmentSettings = z.infer<typeof replenishmentSettingsSchema>;
export const updateReplenishmentSettingsSchema = z.strictObject({
  expectedVersion: z.int().positive(),
  pickingStrategy: pickingStrategySchema,
});
export type UpdateReplenishmentSettings = z.infer<typeof updateReplenishmentSettingsSchema>;

/** Manager: mark a STORAGE location as a forward-pick location (pick face) or as reserve storage. */
export const setStorageRoleSchema = z.strictObject({ expectedVersion: z.int().positive(), forwardPick: z.boolean() });
export type SetStorageRoleRequest = z.infer<typeof setStorageRoleSchema>;

export const storageLocationSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  zoneCode: z.string(),
  forwardPick: z.boolean(),
  active: z.boolean(),
  blocked: z.boolean(),
  unitCapacity: z.int().nullable(),
  maxWeightG: z.int().nullable(),
  capabilities: z.array(z.string()),
  /** SKUs physically present or incoming. */
  skuCodes: z.array(z.string()),
  physicalUnits: z.int(),
  version: z.int(),
});
export type StorageLocation = z.infer<typeof storageLocationSchema>;

const policyFields = {
  minQuantity: quantity,
  maxQuantity: positive,
  enabled: z.boolean(),
  thresholdEnabled: z.boolean(),
  demandEnabled: z.boolean(),
};
const minBelowMax = (value: { minQuantity: number; maxQuantity: number }) => value.minQuantity < value.maxQuantity;
const minBelowMaxIssue = { message: 'The minimum must be below the maximum.', path: ['minQuantity'] };

export const createReplenishmentPolicySchema = z
  .strictObject({ skuId: z.uuid(), locationId: z.uuid(), ...policyFields })
  .refine(minBelowMax, minBelowMaxIssue);
export type CreateReplenishmentPolicy = z.infer<typeof createReplenishmentPolicySchema>;
export const updateReplenishmentPolicySchema = z
  .strictObject({ expectedVersion: z.int().positive(), ...policyFields })
  .refine(minBelowMax, minBelowMaxIssue);
export type UpdateReplenishmentPolicy = z.infer<typeof updateReplenishmentPolicySchema>;

export const replenishmentPolicySchema = z.object({
  id: z.uuid(),
  sku: z.object({ id: z.uuid(), code: z.string(), name: z.string() }),
  location: z.object({ id: z.uuid(), code: z.string(), forwardPick: z.boolean() }),
  ...policyFields,
  version: z.int(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ReplenishmentPolicy = z.infer<typeof replenishmentPolicySchema>;

/**
 * Why a policy did or did not produce work in one planning evaluation.
 * NOT_NEEDED: neither trigger applies. PLANNED: work created for the full need.
 * PARTIAL: some work created, but reserve stock covered only part of the need (shortage).
 * SHORTAGE: need exists but no eligible reserve stock. NO_ROOM: the pick face is full (stock still
 * awaiting picks occupies it); a later cycle plans once picks free space. BLOCKED: the location
 * cannot take stock now (inactive, blocked, incompatible, unknown weight). INACTIVE: disabled policy,
 * not a forward-pick location, or the warehouse uses direct picking.
 */
export const policyPlanStatusSchema = z.enum(['NOT_NEEDED', 'PLANNED', 'PARTIAL', 'SHORTAGE', 'NO_ROOM', 'BLOCKED', 'INACTIVE']);
export type PolicyPlanStatus = z.infer<typeof policyPlanStatusSchema>;

export const plannedMoveSchema = z.object({
  sourceBalanceId: z.uuid(),
  sourceLocationCode: z.string(),
  lotId: z.uuid(),
  batchCode: z.string().nullable(),
  expiryDate: z.string().nullable(),
  quantity: positive,
  /** Set when the move was created as a task (not in a preview). */
  taskId: z.uuid().nullable(),
});
export type PlannedMove = z.infer<typeof plannedMoveSchema>;

export const policyPlanSchema = z.object({
  policyId: z.uuid(),
  skuId: z.uuid(),
  skuCode: z.string(),
  locationId: z.uuid(),
  locationCode: z.string(),
  minQuantity: quantity,
  maxQuantity: positive,
  thresholdEnabled: z.boolean(),
  demandEnabled: z.boolean(),
  /** All units physically at the pick face (any condition), unidentified custody excluded. */
  physicalUnits: quantity,
  /** Eligible units of the SKU at the pick face, reserved or not. */
  eligibleUnits: quantity,
  /** Eligible, not reserved and not claimed: what new orders can still be allocated here. */
  availableUnits: quantity,
  /** Remaining units of active tasks bringing this SKU to the pick face. */
  incomingUnits: quantity,
  /** availableUnits + incomingUnits: the level compared with the minimum. */
  projectedUnits: quantity,
  /** Units that can still be added: maximum, unit capacity and weight limit, net of stock and pending incoming. */
  roomUnits: quantity,
  /** Share of the SKU's unserved demand that this pick face is asked to cover. */
  demandUnits: quantity,
  thresholdTriggered: z.boolean(),
  demandTriggered: z.boolean(),
  trigger: replenishmentTriggerSchema.nullable(),
  neededUnits: quantity,
  plannedUnits: quantity,
  shortageUnits: quantity,
  moves: z.array(plannedMoveSchema),
  status: policyPlanStatusSchema,
  explanation: z.string(),
});
export type PolicyPlan = z.infer<typeof policyPlanSchema>;

export const skuDemandSchema = z.object({
  skuId: z.uuid(),
  skuCode: z.string(),
  /** Requested units of OPEN orders plus deficits of reserved or released orders. */
  unbackedDemandUnits: quantity,
  pickFaceAvailableUnits: quantity,
  pickFaceIncomingUnits: quantity,
  /** max(0, demand − available − incoming) before this evaluation planned anything. */
  shortfallUnits: quantity,
  /** Eligible reserve units not yet claimed by replenishment. */
  reserveAvailableUnits: quantity,
  /** The largest single unbacked order line, and the sum of the SKU's enabled pick-face maxima. */
  largestLineUnits: quantity,
  pickFaceMaximumUnits: quantity,
  /** A whole-order reservation of the largest line can never fit the configured pick faces. */
  exceedsPickFaceCapacity: z.boolean(),
});
export type SkuDemand = z.infer<typeof skuDemandSchema>;

export const replenishmentPlanSchema = z.object({
  pickingStrategy: pickingStrategySchema,
  evaluatedAt: z.iso.datetime(),
  /** False for a read-only preview; true when tasks were created. */
  applied: z.boolean(),
  policies: z.array(policyPlanSchema),
  skus: z.array(skuDemandSchema),
  createdTaskIds: z.array(z.uuid()),
});
export type ReplenishmentPlan = z.infer<typeof replenishmentPlanSchema>;

/** Manager: run planning now, for every enabled policy or one SKU's policies. */
export const runReplenishmentPlanSchema = z.strictObject({ skuId: z.uuid().nullable() });
export type RunReplenishmentPlan = z.infer<typeof runReplenishmentPlanSchema>;

export const waitingOrderSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  holdReason: z.string().nullable(),
  version: z.int(),
  lines: z.array(z.object({ skuId: z.uuid(), skuCode: z.string(), quantity: positive })),
});
export type WaitingOrder = z.infer<typeof waitingOrderSchema>;

export const replenishmentOverviewSchema = z.object({
  settings: replenishmentSettingsSchema,
  locations: z.array(storageLocationSchema),
  policies: z.array(replenishmentPolicySchema),
  plan: replenishmentPlanSchema,
  tasks: z.array(taskSchema),
  waitingOrders: z.array(waitingOrderSchema),
});
export type ReplenishmentOverview = z.infer<typeof replenishmentOverviewSchema>;
