import { inventorySummarySchema, type InventorySummary } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';
import { warehouseKey, warehousePath } from '../setup/data';

/** Stock position per SKU on the warehouse's business date, with unidentified custody kept apart. */
export function useInventorySummary(warehouseId: string) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'inventory', 'summary'],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/inventory/summary`, { schema: inventorySummarySchema }),
  });
}

export interface StockTotals {
  physical: number;
  available: number;
  reserved: number;
  custody: number;
  pendingQc: number;
  restricted: number;
  deficit: number;
  /**
   * Physical stock that is none of the above: accepted, but neither reserved nor reservable now
   * (awaiting putaway, claimed by a task, in a blocked location, expired or frozen). Null when the
   * reported figures overlap (for example picked goods that were restricted later), because the
   * parts then no longer add up to the physical total.
   */
  other: number | null;
}

export function stockTotals(summary: Pick<InventorySummary, 'skus'>): StockTotals {
  const sum = (pick: (sku: InventorySummary['skus'][number]) => number) => summary.skus.reduce((total, sku) => total + pick(sku), 0);
  const totals = {
    physical: sum((sku) => sku.physical),
    available: sum((sku) => sku.available),
    reserved: sum((sku) => sku.reserved),
    custody: sum((sku) => sku.fulfilmentCustody),
    pendingQc: sum((sku) => sku.byCondition.PENDING_QC),
    restricted: sum((sku) => sku.restricted),
    deficit: sum((sku) => sku.deficit),
  };
  const other = totals.physical - totals.available - totals.reserved - totals.custody - totals.pendingQc - totals.restricted;
  return { ...totals, other: other >= 0 ? other : null };
}
