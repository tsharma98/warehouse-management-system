import { balanceListSchema, exceptionListSchema, locationListSchema, taskListSchema } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import { readAll } from '@/lib/read-all';
import { queryString, warehouseKey, warehousePath } from '../setup/data';

/** Conditions that keep goods in the building but out of use. */
export const HELD_CONDITIONS = ['QC_HOLD', 'REJECTED', 'DAMAGED', 'RESTRICTED'] as const;

// All under the warehouse key, so every recorded command refreshes the plan too.
const key = (warehouseId: string, ...rest: unknown[]) => [...warehouseKey(warehouseId), 'floor-plan', ...rest];

export function useAllLocations(warehouseId: string) {
  return useQuery({ queryKey: key(warehouseId, 'locations'), queryFn: () => readAll(`${warehousePath(warehouseId)}/locations`, locationListSchema) });
}

export function useActiveTasks(warehouseId: string) {
  return useQuery({ queryKey: key(warehouseId, 'tasks'), queryFn: () => readAll(`${warehousePath(warehouseId)}/tasks?status=ACTIVE`, taskListSchema) });
}

export function useOpenExceptions(warehouseId: string) {
  return useQuery({ queryKey: key(warehouseId, 'exceptions'), queryFn: () => readAll(`${warehousePath(warehouseId)}/exceptions?status=OPEN`, exceptionListSchema) });
}

const readBalances = (warehouseId: string, filter: { skuId?: string; locationId?: string; condition?: string }) => readAll(`${warehousePath(warehouseId)}/inventory/balances${queryString(filter)}`, balanceListSchema);

/** Where one product is, in every condition. */
export function useProductStock(warehouseId: string, skuId: string | undefined) {
  return useQuery({ queryKey: key(warehouseId, 'product', skuId), queryFn: () => readBalances(warehouseId, { skuId }), enabled: Boolean(skuId) });
}

export function useHeldStock(warehouseId: string, enabled: boolean) {
  return useQuery({
    queryKey: key(warehouseId, 'held'),
    queryFn: async () => {
      const lists = await Promise.all(HELD_CONDITIONS.map((condition) => readBalances(warehouseId, { condition })));
      return { items: lists.flatMap((list) => list.items), complete: lists.every((list) => list.complete) };
    },
    enabled,
  });
}

export function useLocationStock(warehouseId: string, locationId: string) {
  return useQuery({ queryKey: key(warehouseId, 'location', locationId), queryFn: () => readBalances(warehouseId, { locationId }) });
}
