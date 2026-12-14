import { balanceListSchema, inboundOrderDetailSchema, inboundOrderListSchema, putawayDestinationListSchema, type InboundOrderStatus, type InboundOrderSummary, type InboundStock } from '@wms/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { Tone } from '@/components/tone';
import { apiRequest } from '@/lib/api';
import { readAll } from '@/lib/read-all';
import { couldBePicked, type PickedLookup } from './received';
import { queryString, warehouseKey, warehousePath } from '../setup/data';

export interface InboundOrderFilters {
  state?: 'OPEN' | 'CLOSED';
  q?: string;
  limit: number;
  offset: number;
}

export function useInboundOrders(warehouseId: string, filters: InboundOrderFilters) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'inbound-orders', filters],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/inbound-orders${queryString({ ...filters })}`, { schema: inboundOrderListSchema }),
    placeholderData: keepPreviousData,
  });
}

export function useInboundOrder(warehouseId: string, orderId: string | undefined) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'inbound-order', orderId],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/inbound-orders/${orderId}`, { schema: inboundOrderDetailSchema }),
    enabled: Boolean(orderId),
  });
}

/**
 * Which of a delivery's balances are goods picked for an order. The delivery itself does not say;
 * the stock record does (its commitment, which never changes for one balance). A balance that this
 * read does not return stays unknown.
 */
export function usePickedLookup(warehouseId: string, stock: InboundStock[]) {
  const rows = stock.filter(couldBePicked);
  const lots = [...new Set(rows.map((row) => row.lotId))];
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'inventory', 'picked', rows.map((row) => row.balanceId).sort()],
    queryFn: async (): Promise<PickedLookup> => {
      const lists = await Promise.all(lots.map((lotId) => readAll(`${warehousePath(warehouseId)}/inventory/balances${queryString({ lotId, includeEmpty: true })}`, balanceListSchema)));
      return new Map(lists.flatMap((list) => list.items).map((balance) => [balance.id, balance.commitmentId !== null]));
    },
    placeholderData: keepPreviousData,
  });
}

/** Every active storage location checked against the putaway rules for this stock and quantity. */
export function usePutawayDestinations(warehouseId: string, balanceId: string, quantity: number | null) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'putaway-destinations', balanceId, quantity],
    queryFn: () =>
      apiRequest(`${warehousePath(warehouseId)}/inbound/putaway-destinations${queryString({ balanceId, quantity: quantity ?? undefined })}`, {
        schema: putawayDestinationListSchema,
      }),
    enabled: quantity !== null && quantity > 0,
  });
}

export const INBOUND_STATUS_LABELS: Record<InboundOrderStatus, string> = {
  EXPECTED: 'Expected',
  RECEIVING: 'Receiving',
  RECEIVED: 'Received',
  CLOSED: 'Closed',
};

export const inboundStatusTone = (status: InboundOrderStatus): Tone => (status === 'RECEIVED' ? 'good' : status === 'RECEIVING' ? 'info' : 'neutral');

/** Goods are still outstanding after the expected date, by the warehouse's own business date. */
export const isOverdue = (order: Pick<InboundOrderSummary, 'expectedDate' | 'remaining' | 'status'>, businessDate: string | undefined): boolean =>
  businessDate !== undefined && order.status !== 'CLOSED' && order.remaining > 0 && order.expectedDate < businessDate;
