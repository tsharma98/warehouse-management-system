import type {
  CreateReplenishmentPolicy,
  ReplenishmentPolicy,
  ReplenishmentSettings,
  SetStorageRoleRequest,
  StorageLocation,
  UpdateReplenishmentPolicy,
  UpdateReplenishmentSettings,
} from '@wms/contracts';
import { AppError } from '../../plugins/errors.js';
import { findLocation, findSku, isCompatible } from '../catalog/catalog.repository.js';
import { locationLoad } from '../inventory/stock-state.js';
import type { CommandContext, CommandDefinition } from '../operations/run-command.js';
import { CLAIMING_STATUSES_SQL } from '../inventory/stock-state.js';
import { findStorageLocation, readSettings, requirePolicy } from './replenishment.repository.js';

/**
 * REP-01 configuration commands (manager only, warehouse-locked, idempotent and audited through the
 * kernel). Nothing here moves stock or changes a commitment. D-050: picking strategy and storage
 * role; D-051: product-location policies and their validation.
 */
const MANAGER = ['MANAGER'] as const;
const stale = (what: string) => new AppError(409, 'STALE_VERSION', `${what} changed. Reload before saving.`);

export const updateReplenishmentSettingsCommand: CommandDefinition<UpdateReplenishmentSettings, ReplenishmentSettings> = {
  name: 'replenishment.configure',
  roles: MANAGER,
  async execute(ctx, payload) {
    const before = await readSettings(ctx.manager, ctx.warehouse.id);
    if (before.version !== payload.expectedVersion) throw stale('Picking settings');
    // Existing commitments and tasks stay valid either way: the strategy only governs new allocations.
    await ctx.manager.query(
      `UPDATE wms.warehouses SET picking_strategy = $2, replenishment_version = replenishment_version + 1, updated_at = $3 WHERE id = $1`,
      [ctx.warehouse.id, payload.pickingStrategy, ctx.now],
    );
    const result = await readSettings(ctx.manager, ctx.warehouse.id);
    await ctx.audit({ entityType: 'warehouse', entityId: ctx.warehouse.id, action: 'replenishment.configure', before, after: result });
    return { outcome: 'APPLIED', result };
  },
};

/**
 * Marks a STORAGE location as a forward-pick location or as reserve storage. Clearing the role is
 * refused while an enabled policy or active replenishment work targets the location (BP-03:
 * resolve dependencies first). The location's version is bumped, so concurrent master-data edits
 * of the same location see a stale version.
 */
export const setStorageRoleCommand: CommandDefinition<SetStorageRoleRequest, StorageLocation> = {
  name: 'replenishment.set-storage-role',
  roles: MANAGER,
  async execute(ctx, payload) {
    const location = await findLocation(ctx.manager, ctx.warehouse.id, ctx.target);
    if (!location) throw new AppError(404, 'NOT_FOUND', 'Location not found.');
    if (location.version !== payload.expectedVersion) throw stale('The location');
    if (location.type !== 'STORAGE') {
      throw new AppError(409, 'INVALID_TRANSITION', `Only STORAGE locations can be pick faces; ${location.code} is ${location.type}.`);
    }
    const before = await findStorageLocation(ctx.manager, ctx.warehouse.id, location.id);
    if (payload.forwardPick && !before?.forwardPick) {
      const [outgoing] = await ctx.manager.query<unknown[]>(
        `SELECT t.id FROM wms.tasks t JOIN wms.inventory_balances b ON b.id=t.source_balance_id
          WHERE t.warehouse_id=$1 AND b.location_id=$2 AND t.type='REPLENISHMENT'
            AND t.status IN ${CLAIMING_STATUSES_SQL} LIMIT 1`,
        [ctx.warehouse.id, location.id],
      );
      if (outgoing) throw new AppError(409, 'INVALID_TRANSITION', `${location.code} supplies active replenishment work. Finish or reconcile it before changing its role.`);
    }
    if (!payload.forwardPick && before?.forwardPick) {
      const [dependency] = await ctx.manager.query<{ kind: string }[]>(
        `SELECT 'an enabled replenishment policy' AS kind FROM wms.replenishment_policies
          WHERE warehouse_id = $1 AND location_id = $2 AND enabled
         UNION ALL
         SELECT 'active replenishment work' FROM wms.tasks
          WHERE warehouse_id = $1 AND destination_location_id = $2 AND type = 'REPLENISHMENT' AND status IN ${CLAIMING_STATUSES_SQL}
         LIMIT 1`,
        [ctx.warehouse.id, location.id],
      );
      if (dependency) {
        throw new AppError(409, 'INVALID_TRANSITION', `${location.code} still has ${dependency.kind}. Disable the policy or finish the work first.`);
      }
    }
    if (before?.forwardPick === payload.forwardPick) {
      return { outcome: 'APPLIED', result: before };
    }
    await ctx.manager.query(
      `UPDATE wms.locations SET forward_pick = $3, version = version + 1, updated_at = $4 WHERE warehouse_id = $1 AND id = $2`,
      [ctx.warehouse.id, location.id, payload.forwardPick, ctx.now],
    );
    const result = await findStorageLocation(ctx.manager, ctx.warehouse.id, location.id);
    if (!result) throw new Error('Location vanished inside its own command.');
    await ctx.audit({
      entityType: 'location',
      entityId: location.id,
      action: 'location.set-storage-role',
      before: { forwardPick: before?.forwardPick ?? false },
      after: { forwardPick: payload.forwardPick },
    });
    return { outcome: 'APPLIED', result };
  },
};

/**
 * Policy validation (D-051), refused with no write:
 * - 0 <= min < max (schema and database);
 * - the SKU and location belong to this warehouse; the SKU is active; the location is an active
 *   forward-pick STORAGE location;
 * - the location satisfies the SKU's required capabilities (INCOMPATIBLE_LOCATION) and holds or
 *   expects no other SKU and no unidentified goods (MIXED_SKU, homogeneous storage);
 * - max fits the unit capacity (CAPACITY_EXCEEDED) and, where a weight limit is set, max × unit
 *   weight fits it; an unknown unit weight fails closed (WEIGHT_UNKNOWN, BP-01).
 * Creation (including disabled drafts) and enabling validate in full. Administrative disabling
 * retains identity/version/authorization/audit checks without requiring unusable configuration.
 */
async function validatePolicy(ctx: CommandContext, skuId: string, locationId: string, maxQuantity: number): Promise<void> {
  const sku = await findSku(ctx.manager, ctx.warehouse.id, skuId);
  if (!sku) throw new AppError(404, 'NOT_FOUND', 'SKU not found.');
  if (!sku.active) throw new AppError(409, 'INVALID_TRANSITION', `SKU ${sku.code} is inactive.`);
  const location = await findLocation(ctx.manager, ctx.warehouse.id, locationId);
  if (!location) throw new AppError(404, 'NOT_FOUND', 'Location not found.');
  const role = await findStorageLocation(ctx.manager, ctx.warehouse.id, location.id);
  if (location.type !== 'STORAGE' || !role?.forwardPick) {
    throw new AppError(409, 'INVALID_TRANSITION', `${location.code} is not a forward-pick location. Mark it as a pick face first.`);
  }
  if (!location.active) throw new AppError(409, 'LOCATION_UNAVAILABLE', `Location ${location.code} is inactive.`);
  if (!isCompatible(location.capabilities, sku.requiredCapabilities)) {
    throw new AppError(409, 'INCOMPATIBLE_LOCATION', `Location ${location.code} does not support SKU ${sku.code}.`, {
      required: sku.requiredCapabilities,
      available: location.capabilities,
    });
  }
  const load = await locationLoad(ctx.manager, ctx.warehouse.id, location.id);
  const others = [...load.skuIds].filter((id) => id !== sku.id);
  if (others.length > 0 || load.unidentifiedUnits > 0n) {
    throw new AppError(409, 'MIXED_SKU', `Location ${location.code} holds or expects another SKU or unidentified goods.`);
  }
  if (location.unitCapacity !== null && maxQuantity > location.unitCapacity) {
    throw new AppError(409, 'CAPACITY_EXCEEDED', `The maximum ${maxQuantity} exceeds the unit capacity ${location.unitCapacity} of ${location.code}.`, {
      unitCapacity: location.unitCapacity,
      maxQuantity,
    });
  }
  if (location.maxWeightG !== null) {
    if (sku.unitWeightG === null) {
      throw new AppError(409, 'WEIGHT_UNKNOWN', `${location.code} has a weight limit and the unit weight of ${sku.code} is unknown.`);
    }
    if (BigInt(maxQuantity) * BigInt(sku.unitWeightG) > BigInt(location.maxWeightG)) {
      throw new AppError(409, 'WEIGHT_EXCEEDED', `${maxQuantity} units of ${sku.code} exceed the weight limit of ${location.code}.`, {
        maxWeightG: location.maxWeightG,
        unitWeightG: sku.unitWeightG,
        maxQuantity,
      });
    }
  }
}

const policyAudit = (policy: Pick<ReplenishmentPolicy, 'minQuantity' | 'maxQuantity' | 'enabled' | 'thresholdEnabled' | 'demandEnabled'>) => ({
  minQuantity: policy.minQuantity,
  maxQuantity: policy.maxQuantity,
  enabled: policy.enabled,
  thresholdEnabled: policy.thresholdEnabled,
  demandEnabled: policy.demandEnabled,
});

export const createPolicyCommand: CommandDefinition<CreateReplenishmentPolicy, ReplenishmentPolicy> = {
  name: 'replenishment-policy.create',
  roles: MANAGER,
  async execute(ctx, payload) {
    await validatePolicy(ctx, payload.skuId, payload.locationId, payload.maxQuantity);
    const [existing] = await ctx.manager.query<{ id: string }[]>(
      `SELECT id FROM wms.replenishment_policies WHERE warehouse_id = $1 AND location_id = $2`,
      [ctx.warehouse.id, payload.locationId],
    );
    if (existing) throw new AppError(409, 'ALREADY_EXISTS', 'This pick face already has a policy. Edit it instead.', { policyId: existing.id });
    const [row] = await ctx.manager.query<{ id: string }[]>(
      `INSERT INTO wms.replenishment_policies (warehouse_id, sku_id, location_id, min_quantity, max_quantity, enabled,
                                               threshold_enabled, demand_enabled, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) RETURNING id`,
      [ctx.warehouse.id, payload.skuId, payload.locationId, payload.minQuantity, payload.maxQuantity, payload.enabled,
        payload.thresholdEnabled, payload.demandEnabled, ctx.now],
    );
    if (!row) throw new Error('Policy insert returned no row.');
    const result = await requirePolicy(ctx.manager, ctx.warehouse.id, row.id);
    await ctx.audit({
      entityType: 'replenishment_policy',
      entityId: row.id,
      action: 'replenishment-policy.create',
      after: { skuId: payload.skuId, locationId: payload.locationId, ...policyAudit(result) },
    });
    return { outcome: 'APPLIED', status: 201, result };
  },
};

/** The SKU and location of a policy are fixed; thresholds and switches are replaced as a whole. */
export const updatePolicyCommand: CommandDefinition<UpdateReplenishmentPolicy, ReplenishmentPolicy> = {
  name: 'replenishment-policy.update',
  roles: MANAGER,
  async execute(ctx, payload) {
    const before = await requirePolicy(ctx.manager, ctx.warehouse.id, ctx.target);
    if (before.version !== payload.expectedVersion) throw stale('The policy');
    // Disabling is an administrative recovery action; never require unusable stock/location
    // configuration to become usable first. Creation and every enable still validate in full.
    if (payload.enabled) await validatePolicy(ctx, before.sku.id, before.location.id, payload.maxQuantity);
    await ctx.manager.query(
      `UPDATE wms.replenishment_policies
          SET min_quantity = $3, max_quantity = $4, enabled = $5, threshold_enabled = $6, demand_enabled = $7,
              version = version + 1, updated_at = $8
        WHERE warehouse_id = $1 AND id = $2`,
      [ctx.warehouse.id, before.id, payload.minQuantity, payload.maxQuantity, payload.enabled, payload.thresholdEnabled,
        payload.demandEnabled, ctx.now],
    );
    const result = await requirePolicy(ctx.manager, ctx.warehouse.id, before.id);
    await ctx.audit({ entityType: 'replenishment_policy', entityId: before.id, action: 'replenishment-policy.update', before: policyAudit(before), after: policyAudit(result) });
    return { outcome: 'APPLIED', result };
  },
};
