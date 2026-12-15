import type {
  CreateLocationRequest,
  CreateSkuRequest,
  CreateZoneRequest,
  Location,
  Sku,
  UpdateLocationRequest,
  UpdateSkuRequest,
  UpdateZoneRequest,
  Zone,
} from '@wms/contracts';
import { toBigInt } from '../../db/numbers.js';
import { AppError } from '../../plugins/errors.js';
import { locationLoad } from '../inventory/stock-state.js';
import type { CommandContext, CommandDefinition } from '../operations/run-command.js';
import {
  findLocation,
  findSku,
  findZone,
  isCompatible,
  type LocationRecord,
  type SkuRecord,
} from './catalog.repository.js';
import { toLocationDto, toSkuDto, zoneDto } from './catalog.dto.js';

/**
 * Manager-only master-data commands (FR-001, FR-023, FR-024; role matrix REQUIREMENTS §8). Each runs
 * in the command kernel: warehouse lock, idempotent replay, audit with before/after, and a 409
 * STALE_VERSION when the editor's `expectedVersion` is not current. Configuration changes that
 * would invalidate existing stock or pending claims are rejected; dependencies must be resolved
 * first (BP-03). Codes are fixed after creation.
 */

const MANAGER = ['MANAGER'] as const;

function assertVersion(entity: string, current: number, expected: number): void {
  if (current !== expected) {
    throw new AppError(409, 'STALE_VERSION', `This ${entity} was changed by someone else. Reload and try again.`, {
      currentVersion: current,
      expectedVersion: expected,
    });
  }
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value) => b.includes(value));

// ---------------------------------------------------------------- zones

export const createZoneCommand: CommandDefinition<CreateZoneRequest, Zone> = {
  name: 'zone.create',
  roles: MANAGER,
  async execute(ctx, payload) {
    await assertZoneUnique(ctx, payload.code, payload.name);
    const [row] = await ctx.manager.query<{ id: string }[]>(
      `INSERT INTO wms.zones (warehouse_id, code, name, created_at, updated_at) VALUES ($1, $2, $3, $4, $4) RETURNING id`,
      [ctx.warehouse.id, payload.code, payload.name, ctx.now],
    );
    if (!row) throw new Error('Zone insert returned no row.');
    const zone = zoneDto({ id: row.id, code: payload.code, name: payload.name, version: 1 }, 0);
    await ctx.audit({ entityType: 'zone', entityId: zone.id, action: 'zone.create', after: zone });
    return { outcome: 'APPLIED', status: 201, result: zone };
  },
};

export const updateZoneCommand: CommandDefinition<UpdateZoneRequest, Zone> = {
  name: 'zone.update',
  roles: MANAGER,
  async execute(ctx, payload) {
    const before = await findZone(ctx.manager, ctx.warehouse.id, ctx.target);
    if (!before) throw new AppError(404, 'NOT_FOUND', 'Zone not found.');
    assertVersion('zone', before.version, payload.expectedVersion);
    if (payload.name.toLowerCase() !== before.name.toLowerCase()) await assertZoneUnique(ctx, null, payload.name);
    await ctx.manager.query(`UPDATE wms.zones SET name = $3, version = version + 1, updated_at = $4 WHERE warehouse_id = $1 AND id = $2`, [
      ctx.warehouse.id,
      before.id,
      payload.name,
      ctx.now,
    ]);
    const [count] = await ctx.manager.query<{ n: number }[]>(`SELECT count(*)::int AS n FROM wms.locations WHERE zone_id = $1`, [before.id]);
    const after = zoneDto({ ...before, name: payload.name, version: before.version + 1 }, count?.n ?? 0);
    await ctx.audit({ entityType: 'zone', entityId: before.id, action: 'zone.update', before: { name: before.name }, after: { name: after.name } });
    return { outcome: 'APPLIED', result: after };
  },
};

async function assertZoneUnique(ctx: CommandContext, code: string | null, name: string): Promise<void> {
  const [clash] = await ctx.manager.query<{ code: string }[]>(
    `SELECT code FROM wms.zones WHERE warehouse_id = $1 AND (code = $2 OR lower(name) = lower($3)) LIMIT 1`,
    [ctx.warehouse.id, code, name],
  );
  if (clash) throw new AppError(409, 'ALREADY_EXISTS', 'A zone with this code or name already exists.');
}

// ---------------------------------------------------------------- locations

export const createLocationCommand: CommandDefinition<CreateLocationRequest, Location> = {
  name: 'location.create',
  roles: MANAGER,
  async execute(ctx, payload) {
    const zone = await findZone(ctx.manager, ctx.warehouse.id, payload.zoneId);
    if (!zone) throw new AppError(404, 'NOT_FOUND', 'Zone not found.');
    const [clash] = await ctx.manager.query<unknown[]>(`SELECT 1 FROM wms.locations WHERE warehouse_id = $1 AND code = $2`, [
      ctx.warehouse.id,
      payload.code,
    ]);
    if (clash) throw new AppError(409, 'ALREADY_EXISTS', `Location ${payload.code} already exists.`);
    const { spatial } = payload;
    const [row] = await ctx.manager.query<{ id: string }[]>(
      `INSERT INTO wms.locations (warehouse_id, zone_id, code, type, blocked, capabilities, unit_capacity, max_weight_g,
                                  x, y, z, width, height, depth, aisle, rack, level, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $18) RETURNING id`,
      [
        ctx.warehouse.id,
        zone.id,
        payload.code,
        payload.type,
        payload.blocked,
        payload.capabilities,
        payload.unitCapacity,
        payload.maxWeightG,
        spatial.x,
        spatial.y,
        spatial.z,
        spatial.width,
        spatial.height,
        spatial.depth,
        spatial.aisle,
        spatial.rack,
        spatial.level,
        ctx.now,
      ],
    );
    if (!row) throw new Error('Location insert returned no row.');
    const location = await locationResult(ctx, row.id);
    await ctx.audit({ entityType: 'location', entityId: location.id, action: 'location.create', after: locationConfig(location) });
    return { outcome: 'APPLIED', status: 201, result: location };
  },
};

export const updateLocationCommand: CommandDefinition<UpdateLocationRequest, Location> = {
  name: 'location.update',
  roles: MANAGER,
  async execute(ctx, payload) {
    const before = await findLocation(ctx.manager, ctx.warehouse.id, ctx.target);
    if (!before) throw new AppError(404, 'NOT_FOUND', 'Location not found.');
    assertVersion('location', before.version, payload.expectedVersion);
    await assertLocationChangeKeepsStockValid(ctx, before, payload);

    const { spatial } = payload;
    await ctx.manager.query(
      `UPDATE wms.locations
          SET type = $3, active = $4, blocked = $5, capabilities = $6, unit_capacity = $7, max_weight_g = $8,
              x = $9, y = $10, z = $11, width = $12, height = $13, depth = $14, aisle = $15, rack = $16, level = $17,
              version = version + 1, updated_at = $18
        WHERE warehouse_id = $1 AND id = $2`,
      [
        ctx.warehouse.id,
        before.id,
        payload.type,
        payload.active,
        payload.blocked,
        payload.capabilities,
        payload.unitCapacity,
        payload.maxWeightG,
        spatial.x,
        spatial.y,
        spatial.z,
        spatial.width,
        spatial.height,
        spatial.depth,
        spatial.aisle,
        spatial.rack,
        spatial.level,
        ctx.now,
      ],
    );
    const after = await locationResult(ctx, before.id);
    await ctx.audit({
      entityType: 'location',
      entityId: before.id,
      action: 'location.update',
      before: locationConfig(before),
      after: locationConfig(after),
    });
    return { outcome: 'APPLIED', result: after };
  },
};

function locationConfig(location: LocationRecord | Location) {
  const { type, active, blocked, capabilities, unitCapacity, maxWeightG, spatial, version } = location;
  return { code: location.code, type, active, blocked, capabilities, unitCapacity, maxWeightG, spatial, version };
}

async function locationResult(ctx: CommandContext, locationId: string): Promise<Location> {
  const record = await findLocation(ctx.manager, ctx.warehouse.id, locationId);
  if (!record) throw new Error('Location vanished inside its own command.');
  return toLocationDto(record, await locationLoad(ctx.manager, ctx.warehouse.id, locationId));
}

/** True when anything is at, or bound for or from, the location: stock, unknown goods, claims or S. */
async function locationInUse(ctx: CommandContext, locationId: string): Promise<boolean> {
  const [row] = await ctx.manager.query<{ in_use: boolean }[]>(
    `SELECT EXISTS (SELECT FROM wms.inventory_balances b WHERE b.location_id = $1 AND b.quantity > 0)
         OR EXISTS (SELECT FROM wms.exceptions e WHERE e.location_id = $1 AND e.unidentified_remaining > 0)
         OR EXISTS (SELECT FROM wms.tasks t WHERE t.destination_location_id = $1 AND t.status IN ('OPEN', 'IN_PROGRESS', 'EXCEPTION'))
         OR EXISTS (SELECT FROM wms.tasks t JOIN wms.inventory_balances b ON b.id = t.source_balance_id
                     WHERE b.location_id = $1 AND t.status IN ('OPEN', 'IN_PROGRESS', 'EXCEPTION'))
         OR EXISTS (SELECT FROM wms.commitments c JOIN wms.inventory_balances b ON b.id = c.source_balance_id
                     WHERE b.location_id = $1 AND c.s > 0) AS in_use`,
    [locationId],
  );
  return row?.in_use ?? false;
}

/**
 * BP-03: a change may not invalidate stock or pending claims already at the location. Type and
 * deactivation need an unused location; capability, unit and weight changes are checked against
 * what is there or incoming. Changes that relax a constraint, blocking, and spatial metadata
 * (AT-24) are always allowed.
 */
async function assertLocationChangeKeepsStockValid(ctx: CommandContext, before: LocationRecord, next: UpdateLocationRequest): Promise<void> {
  const typeChanged = next.type !== before.type;
  const deactivated = before.active && !next.active;
  if (typeChanged) {
    // Experimental replenishment (D-050): only STORAGE can be a pick face (locations_forward_pick_ck).
    const [role] = await ctx.manager.query<{ forward_pick: boolean }[]>(`SELECT forward_pick FROM wms.locations WHERE id = $1`, [before.id]);
    if (role?.forward_pick) {
      throw new AppError(409, 'IN_USE', `Location ${before.code} is a forward-pick location; clear its pick-face role before changing its type.`);
    }
  }
  if ((typeChanged || deactivated) && (await locationInUse(ctx, before.id))) {
    throw new AppError(
      409,
      'IN_USE',
      `Location ${before.code} holds or expects stock; ${typeChanged ? 'its type cannot change' : 'it cannot be deactivated'} until that is resolved.`,
    );
  }

  const load = await locationLoad(ctx.manager, ctx.warehouse.id, before.id);
  if (!sameSet(next.capabilities, before.capabilities) && load.skuIds.size > 0) {
    const rows = await ctx.manager.query<{ code: string; required_capabilities: string[] }[]>(
      `SELECT code, required_capabilities FROM wms.skus WHERE id = ANY($1::uuid[])`,
      [[...load.skuIds]],
    );
    const invalidated = rows.filter(
      (sku) => isCompatible(before.capabilities, sku.required_capabilities) && !isCompatible(next.capabilities, sku.required_capabilities),
    );
    if (invalidated.length > 0) {
      throw new AppError(409, 'INCOMPATIBLE_LOCATION', `Location ${before.code} holds or expects SKUs that need the removed capabilities.`, {
        skuCodes: invalidated.map((sku) => sku.code),
      });
    }
  }

  const capacityTightened = next.unitCapacity !== null && (before.unitCapacity === null || next.unitCapacity < before.unitCapacity);
  if (capacityTightened && load.effectiveUnits > BigInt(next.unitCapacity!)) {
    throw new AppError(409, 'CAPACITY_EXCEEDED', `Location ${before.code} already holds or expects ${load.effectiveUnits} units.`, {
      effectiveUnits: Number(load.effectiveUnits),
      unitCapacity: next.unitCapacity,
    });
  }

  const weightTightened = next.maxWeightG !== null && (before.maxWeightG === null || next.maxWeightG < before.maxWeightG);
  if (weightTightened && load.effectiveUnits > 0n) {
    if (load.effectiveGrams === null) {
      throw new AppError(409, 'WEIGHT_UNKNOWN', `Location ${before.code} holds or expects stock of unknown weight.`);
    }
    if (load.effectiveGrams > BigInt(next.maxWeightG!)) {
      throw new AppError(409, 'WEIGHT_EXCEEDED', `Location ${before.code} already holds or expects ${load.effectiveGrams} g.`, {
        effectiveWeightG: Number(load.effectiveGrams),
        maxWeightG: next.maxWeightG,
      });
    }
  }
}

// ---------------------------------------------------------------- SKUs

export const createSkuCommand: CommandDefinition<CreateSkuRequest, Sku> = {
  name: 'sku.create',
  roles: MANAGER,
  async execute(ctx, payload) {
    await assertScanCodesFree(ctx, null, [payload.code], payload.identifiers);
    const [row] = await ctx.manager.query<{ id: string }[]>(
      `INSERT INTO wms.skus (warehouse_id, code, name, batch_tracked, expiry_tracked, required_capabilities, unit_weight_g,
                             unit_cost, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) RETURNING id`,
      [
        ctx.warehouse.id,
        payload.code,
        payload.name,
        payload.batchTracked,
        payload.expiryTracked,
        payload.requiredCapabilities,
        payload.unitWeightG,
        payload.unitCost,
        ctx.now,
      ],
    );
    if (!row) throw new Error('SKU insert returned no row.');
    await replaceIdentifiers(ctx, row.id, payload.identifiers);
    const sku = await skuResult(ctx, row.id);
    await ctx.audit({ entityType: 'sku', entityId: sku.id, action: 'sku.create', after: sku });
    return { outcome: 'APPLIED', status: 201, result: sku };
  },
};

export const updateSkuCommand: CommandDefinition<UpdateSkuRequest, Sku> = {
  name: 'sku.update',
  roles: MANAGER,
  async execute(ctx, payload) {
    const before = await findSku(ctx.manager, ctx.warehouse.id, ctx.target);
    if (!before) throw new AppError(404, 'NOT_FOUND', 'SKU not found.');
    assertVersion('SKU', before.version, payload.expectedVersion);
    await assertSkuChangeKeepsStockValid(ctx, before, payload);
    await assertScanCodesFree(ctx, before.id, [], payload.identifiers);

    await ctx.manager.query(
      `UPDATE wms.skus
          SET name = $3, batch_tracked = $4, expiry_tracked = $5, required_capabilities = $6, unit_weight_g = $7,
              unit_cost = $8, active = $9, version = version + 1, updated_at = $10
        WHERE warehouse_id = $1 AND id = $2`,
      [
        ctx.warehouse.id,
        before.id,
        payload.name,
        payload.batchTracked,
        payload.expiryTracked,
        payload.requiredCapabilities,
        payload.unitWeightG,
        payload.unitCost,
        payload.active,
        ctx.now,
      ],
    );
    await replaceIdentifiers(ctx, before.id, payload.identifiers);
    const after = await skuResult(ctx, before.id);
    await ctx.audit({ entityType: 'sku', entityId: before.id, action: 'sku.update', before: toSkuDto(before), after });
    return { outcome: 'APPLIED', result: after };
  },
};

async function skuResult(ctx: CommandContext, skuId: string): Promise<Sku> {
  const record = await findSku(ctx.manager, ctx.warehouse.id, skuId);
  if (!record) throw new Error('SKU vanished inside its own command.');
  return toSkuDto(record);
}

/** A scan resolves to one SKU: codes and active identifiers are distinct across the warehouse. */
async function assertScanCodesFree(ctx: CommandContext, ownSkuId: string | null, codes: string[], identifiers: string[]): Promise<void> {
  const wanted = [...codes, ...identifiers];
  const [clash] = await ctx.manager.query<{ value: string }[]>(
    `SELECT s.code AS value FROM wms.skus s
      WHERE s.warehouse_id = $1 AND s.code = ANY($2::text[]) AND s.id IS DISTINCT FROM $3
     UNION ALL
     SELECT i.identifier FROM wms.sku_identifiers i
      WHERE i.warehouse_id = $1 AND i.active AND i.identifier = ANY($2::text[]) AND i.sku_id IS DISTINCT FROM $3
     LIMIT 1`,
    [ctx.warehouse.id, wanted, ownSkuId],
  );
  if (clash) throw new AppError(409, 'ALREADY_EXISTS', `${clash.value} is already a SKU code or scan identifier.`, { value: clash.value });
  if (ownSkuId) {
    const [own] = await ctx.manager.query<unknown[]>(`SELECT 1 FROM wms.skus WHERE id = $1 AND code = ANY($2::text[])`, [ownSkuId, identifiers]);
    if (own) throw new AppError(409, 'ALREADY_EXISTS', 'An identifier cannot repeat the SKU code.');
  } else if (codes.some((code) => identifiers.includes(code))) {
    throw new AppError(409, 'ALREADY_EXISTS', 'An identifier cannot repeat the SKU code.');
  }
}

/** Makes the active identifiers exactly `identifiers`: removed ones are deactivated, never deleted. */
async function replaceIdentifiers(ctx: CommandContext, skuId: string, identifiers: string[]): Promise<void> {
  await ctx.manager.query(
    `UPDATE wms.sku_identifiers SET active = false, updated_at = $3
      WHERE sku_id = $1 AND active AND NOT (identifier = ANY($2::text[]))`,
    [skuId, identifiers, ctx.now],
  );
  for (const identifier of identifiers) {
    await ctx.manager.query(
      `INSERT INTO wms.sku_identifiers (warehouse_id, sku_id, identifier, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $4)
       ON CONFLICT (sku_id, identifier) DO UPDATE SET active = true, updated_at = EXCLUDED.updated_at
         WHERE NOT wms.sku_identifiers.active`,
      [ctx.warehouse.id, skuId, identifier, ctx.now],
    );
  }
}

/**
 * BP-03 for SKUs. Tracking flags are fixed once receipt layers exist (BP-11 metadata would no
 * longer match). Deactivation needs no stock, active task or open commitment. Capability and
 * unit-weight changes are checked at every location where the SKU is stored or incoming: a change
 * may not make a valid placement incompatible, overweight, or of unknown weight under a limit.
 */
async function assertSkuChangeKeepsStockValid(ctx: CommandContext, before: SkuRecord, next: UpdateSkuRequest): Promise<void> {
  if (next.batchTracked !== before.batchTracked || next.expiryTracked !== before.expiryTracked) {
    const [lot] = await ctx.manager.query<unknown[]>(`SELECT 1 FROM wms.lots WHERE sku_id = $1 LIMIT 1`, [before.id]);
    if (lot) throw new AppError(409, 'IN_USE', `SKU ${before.code} has receipt layers; its batch and expiry tracking cannot change.`);
  }
  if (before.active && !next.active) {
    const [row] = await ctx.manager.query<{ in_use: boolean }[]>(
      `SELECT EXISTS (SELECT FROM wms.inventory_balances b JOIN wms.lots lt ON lt.id = b.lot_id
                       WHERE lt.sku_id = $1 AND b.quantity > 0)
           OR EXISTS (SELECT FROM wms.tasks t WHERE t.sku_id = $1 AND t.status IN ('OPEN', 'IN_PROGRESS', 'EXCEPTION'))
           OR EXISTS (SELECT FROM wms.commitments c JOIN wms.lots lt ON lt.id = c.lot_id
                       WHERE lt.sku_id = $1 AND c.s + c.f + c.d > 0) AS in_use`,
      [before.id],
    );
    if (row?.in_use) throw new AppError(409, 'IN_USE', `SKU ${before.code} has stock, active tasks or open commitments.`);
  }

  const capabilitiesChanged = !sameSet(next.requiredCapabilities, before.requiredCapabilities);
  const weightChanged = next.unitWeightG !== before.unitWeightG;
  if (!capabilitiesChanged && !weightChanged) return;

  // Locations where the SKU is physically present or has pending incoming claims.
  const locations = await ctx.manager.query<{ id: string; code: string; capabilities: string[]; max_weight_g: string | null }[]>(
    `SELECT l.id, l.code, l.capabilities, l.max_weight_g FROM wms.locations l
      WHERE l.warehouse_id = $1
        AND (EXISTS (SELECT FROM wms.inventory_balances b JOIN wms.lots lt ON lt.id = b.lot_id
                      WHERE b.location_id = l.id AND lt.sku_id = $2 AND b.quantity > 0)
          OR EXISTS (SELECT FROM wms.tasks t WHERE t.destination_location_id = l.id AND t.sku_id = $2
                       AND t.status IN ('OPEN', 'IN_PROGRESS', 'EXCEPTION') AND t.planned > t.confirmed + t.closed_short))
      ORDER BY l.code`,
    [ctx.warehouse.id, before.id],
  );

  if (capabilitiesChanged) {
    const invalidated = locations.filter(
      (location) =>
        isCompatible(location.capabilities, before.requiredCapabilities) && !isCompatible(location.capabilities, next.requiredCapabilities),
    );
    if (invalidated.length > 0) {
      throw new AppError(409, 'INCOMPATIBLE_LOCATION', `SKU ${before.code} is stored or expected where the new requirements are not met.`, {
        locationCodes: invalidated.map((location) => location.code),
      });
    }
  }

  if (weightChanged) {
    for (const location of locations) {
      const limit = toBigInt(location.max_weight_g);
      if (limit === null) continue;
      const load = await locationLoad(ctx.manager, ctx.warehouse.id, location.id);
      const [units] = await ctx.manager.query<{ n: string }[]>(
        `SELECT coalesce((SELECT sum(b.quantity) FROM wms.inventory_balances b JOIN wms.lots lt ON lt.id = b.lot_id
                           WHERE b.location_id = $1 AND lt.sku_id = $2), 0)
              + coalesce((SELECT sum(t.planned - t.confirmed - t.closed_short) FROM wms.tasks t
                           WHERE t.destination_location_id = $1 AND t.sku_id = $2
                             AND t.status IN ('OPEN', 'IN_PROGRESS', 'EXCEPTION')), 0) AS n`,
        [location.id, before.id],
      );
      const skuUnits = toBigInt(units?.n) ?? 0n;
      const validBefore = load.effectiveGrams !== null && load.effectiveGrams <= limit;
      // Only this SKU's contribution changes; the rest of the load keeps its known or unknown weight.
      const after =
        load.effectiveGrams === null || next.unitWeightG === null
          ? null
          : load.effectiveGrams - skuUnits * BigInt(before.unitWeightG ?? 0) + skuUnits * BigInt(next.unitWeightG);
      if (validBefore && after === null) {
        throw new AppError(409, 'WEIGHT_UNKNOWN', `SKU ${before.code} is stored or expected at weight-limited location ${location.code}.`, {
          locationCode: location.code,
        });
      }
      if (validBefore && after !== null && after > limit) {
        throw new AppError(409, 'WEIGHT_EXCEEDED', `Location ${location.code} would exceed its maximum weight.`, {
          locationCode: location.code,
          effectiveWeightG: Number(after),
          maxWeightG: Number(limit),
        });
      }
    }
  }
}
