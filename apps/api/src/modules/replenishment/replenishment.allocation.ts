import type { EntityManager } from 'typeorm';
import { eligibleStock, type BalanceState } from '../inventory/stock-state.js';
import { dedicatedSkuIds, forwardPickLocationIds } from './replenishment.repository.js';

/**
 * Which eligible balances may back a new order allocation (REP-04, D-053).
 *
 * DIRECT warehouses, and SKUs without an enabled policy: every eligible balance, unchanged.
 * DEDICATED warehouses, for SKUs with an enabled policy: only balances at forward-pick locations.
 * Their reserve stock is reachable only through replenishment, so picking never draws on stock
 * that has not physically arrived at a pick face. The FEFO/FIFO order of `eligibleStock` is kept.
 */
type Queryable = Pick<EntityManager, 'query'>;

export async function allocatableStock(db: Queryable, warehouseId: string, skuId: string, businessDate: string): Promise<BalanceState[]> {
  const eligible = await eligibleStock(db, warehouseId, skuId, businessDate);
  if (!(await dedicatedSkuIds(db, warehouseId)).has(skuId)) return eligible;
  const forward = await forwardPickLocationIds(db, warehouseId);
  return eligible.filter((balance) => forward.has(balance.locationId));
}

/**
 * The hold reason for an allocation that failed on a SKU restricted to pick faces, or null when
 * the SKU is picked directly (the caller keeps its generic shortage reason).
 */
export async function dedicatedHoldReason(
  db: Queryable,
  warehouseId: string,
  skuId: string,
  required: number,
  businessDate: string,
): Promise<string | null> {
  if (!(await dedicatedSkuIds(db, warehouseId)).has(skuId)) return null;
  const [sku] = await db.query<{ code: string }[]>(`SELECT code FROM wms.skus WHERE id = $1`, [skuId]);
  const atFaces = (await allocatableStock(db, warehouseId, skuId, businessDate)).reduce((sum, b) => sum + b.available, 0);
  return `Waiting for replenishment: ${sku?.code ?? 'SKU'} needs ${required} at its pick faces; ${atFaces} available there.`;
}
