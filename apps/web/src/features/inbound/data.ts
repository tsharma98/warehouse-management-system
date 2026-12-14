import { inboundOrderDetailSchema, inboundOrderListSchema, putawayDestinationListSchema, type InboundOrderStatus } from '@wms/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';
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

export const inboundStatusTone = (status: InboundOrderStatus): 'neutral' | 'good' | 'warn' | 'bad' =>
  status === 'RECEIVED' ? 'good' : status === 'RECEIVING' ? 'warn' : 'neutral';
