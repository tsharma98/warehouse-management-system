import type { EntityManager } from 'typeorm';
import { AppError } from '../../plugins/errors.js';
import { findLocation, findSku, isCompatible, type LocationRecord, type SkuRecord } from '../catalog/catalog.repository.js';
import { locationLoad, type LocationLoadState } from './stock-state.js';

/**
 * Planned placement rules (FR-001, FR-004, FR-023; INV-07, INV-15; BP-01; ARCHITECTURE §2
 * "Task-derived capacity and claims"). Call under the warehouse lock (inside a command):
 *
 * - `NEW_CLAIM`: before creating a task that will bring `quantity` units of the SKU to the
 *   location. The new claim must fit on top of the current effective load.
 * - `CONFIRM`: before confirming movement into the location against the task's own existing claim.
 *   Converting a valid claim into stock adds nothing net, so a full location accepts it; a location
 *   already over a limit (an actual physical violation) does not.
 *
 * Checks, each reported separately: location active and not blocked; the location's capabilities
 * include every capability the SKU requires; STORAGE holds one SKU (physical or pending, and no
 * unidentified goods); unit capacity and maximum weight where configured, with pending incoming.
 * Where a weight limit is configured, any unknown relevant unit weight (the SKU's, stock present,
 * pending incoming or unidentified goods) rejects the placement (fail closed).
 */
export type PlacementMode = 'NEW_CLAIM' | 'CONFIRM';

export interface PlacementRequest {
  locationId: string;
  skuId: string;
  quantity: number;
  mode: PlacementMode;
}

export interface PlacementCheck {
  location: LocationRecord;
  sku: SkuRecord;
  load: LocationLoadState;
}

interface PlacementContext {
  manager: EntityManager;
  warehouse: { id: string };
}

export async function assertPlacement(ctx: PlacementContext, request: PlacementRequest): Promise<PlacementCheck> {
  const { locationId, skuId, quantity, mode } = request;
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new RangeError('Placement quantity must be a positive integer.');
  const location = await findLocation(ctx.manager, ctx.warehouse.id, locationId);
  if (!location) throw new AppError(404, 'NOT_FOUND', 'Location not found.');
  const sku = await findSku(ctx.manager, ctx.warehouse.id, skuId);
  if (!sku) throw new AppError(404, 'NOT_FOUND', 'SKU not found.');

  if (!location.active || location.blocked) {
    throw new AppError(409, 'LOCATION_UNAVAILABLE', `Location ${location.code} is ${location.active ? 'blocked' : 'inactive'}.`, {
      locationId,
    });
  }
  if (!isCompatible(location.capabilities, sku.requiredCapabilities)) {
    throw new AppError(409, 'INCOMPATIBLE_LOCATION', `Location ${location.code} does not support SKU ${sku.code}.`, {
      locationId,
      required: sku.requiredCapabilities,
      available: location.capabilities,
    });
  }

  const load = await locationLoad(ctx.manager, ctx.warehouse.id, locationId);
  if (location.type === 'STORAGE') {
    const skus = new Set(load.skuIds).add(skuId);
    if (skus.size > 1 || load.unidentifiedUnits > 0n) {
      throw new AppError(409, 'MIXED_SKU', `Storage location ${location.code} holds or expects another SKU.`, { locationId });
    }
  }

  const added = mode === 'NEW_CLAIM' ? BigInt(quantity) : 0n;
  if (location.unitCapacity !== null && load.effectiveUnits + added > BigInt(location.unitCapacity)) {
    throw new AppError(409, 'CAPACITY_EXCEEDED', `Location ${location.code} does not have capacity for ${quantity} more units.`, {
      locationId,
      unitCapacity: location.unitCapacity,
      effectiveUnits: Number(load.effectiveUnits),
      requested: quantity,
    });
  }
  if (location.maxWeightG !== null) {
    if (sku.unitWeightG === null || load.effectiveGrams === null) {
      throw new AppError(409, 'WEIGHT_UNKNOWN', `Location ${location.code} has a weight limit and a relevant unit weight is unknown.`, {
        locationId,
      });
    }
    const addedGrams = added * BigInt(sku.unitWeightG);
    if (load.effectiveGrams + addedGrams > BigInt(location.maxWeightG)) {
      throw new AppError(409, 'WEIGHT_EXCEEDED', `Location ${location.code} would exceed its maximum weight.`, {
        locationId,
        maxWeightG: location.maxWeightG,
        effectiveWeightG: Number(load.effectiveGrams),
        requestedWeightG: Number(addedGrams),
      });
    }
  }
  return { location, sku, load };
}
