import type { EntityManager } from 'typeorm';
import { AppError } from '../../plugins/errors.js';

/**
 * Server-side scan resolution (ARCHITECTURE §4: "Scans send actual entered codes, server resolves
 * and compares, never trust client-derived IDs alone"). A scan is trimmed and upper-cased, then
 * resolved within the warehouse: a location by its code; a SKU by its code or an active scan
 * identifier (the two never collide, enforced by trigger). Workflows compare the resolved entity
 * with the one the task expects and reject a mismatch with 409 IDENTITY_MISMATCH, before any write.
 */
type Queryable = Pick<EntityManager, 'query'>;

export const normalizeScan = (scanned: string): string => scanned.trim().toUpperCase();

export async function resolveLocationScan(
  db: Queryable,
  warehouseId: string,
  scanned: string,
): Promise<{ id: string; code: string } | undefined> {
  const [row] = await db.query<{ id: string; code: string }[]>(
    `SELECT id, code FROM wms.locations WHERE warehouse_id = $1 AND code = $2`,
    [warehouseId, normalizeScan(scanned)],
  );
  return row;
}

export async function resolveSkuScan(
  db: Queryable,
  warehouseId: string,
  scanned: string,
): Promise<{ id: string; code: string } | undefined> {
  const [row] = await db.query<{ id: string; code: string }[]>(
    `SELECT s.id, s.code FROM wms.skus s
      WHERE s.warehouse_id = $1
        AND (s.code = $2 OR EXISTS (SELECT FROM wms.sku_identifiers i
                                     WHERE i.sku_id = s.id AND i.identifier = $2 AND i.active))`,
    [warehouseId, normalizeScan(scanned)],
  );
  return row;
}

export async function assertLocationScan(
  ctx: { manager: EntityManager; warehouse: { id: string } },
  expectedLocationId: string,
  scanned: string,
): Promise<void> {
  const resolved = await resolveLocationScan(ctx.manager, ctx.warehouse.id, scanned);
  if (resolved?.id !== expectedLocationId) {
    throw new AppError(409, 'IDENTITY_MISMATCH', 'The scanned location is not the expected location.', {
      field: 'location',
      scanned: normalizeScan(scanned),
    });
  }
}

export async function assertSkuScan(
  ctx: { manager: EntityManager; warehouse: { id: string } },
  expectedSkuId: string,
  scanned: string,
): Promise<void> {
  const resolved = await resolveSkuScan(ctx.manager, ctx.warehouse.id, scanned);
  if (resolved?.id !== expectedSkuId) {
    throw new AppError(409, 'IDENTITY_MISMATCH', 'The scanned item is not the expected SKU.', {
      field: 'sku',
      scanned: normalizeScan(scanned),
    });
  }
}

/** Batch scans compare exactly after normalization; a lot without a batch accepts no batch scan. */
export function assertBatchScan(expectedBatchCode: string | null, scanned: string | null): void {
  const value = scanned === null ? null : normalizeScan(scanned);
  if ((value || null) !== expectedBatchCode) {
    throw new AppError(409, 'IDENTITY_MISMATCH', 'The scanned batch is not the expected batch.', {
      field: 'batch',
      scanned: value,
    });
  }
}
