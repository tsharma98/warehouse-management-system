import { orderListSchema, orderSchema, outboundDetailSchema, type Order } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';
import { warehouseKey, warehousePath } from '../setup/data';

export type OutboundDetail = ReturnType<typeof outboundDetailSchema.parse>;

/** The order list endpoint returns at most this many orders, newest first, without paging. */
export const ORDER_LIST_LIMIT = 200;

export function useOrders(warehouseId: string) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'orders'],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/orders`, { schema: orderListSchema }),
  });
}

export function useOrder(warehouseId: string, orderId: string | undefined) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'order', orderId],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/orders/${orderId}`, { schema: orderSchema }),
    enabled: Boolean(orderId),
  });
}

/** Package, custody, tasks and open exceptions of one order. */
export function useOutbound(warehouseId: string, orderId: string | undefined) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'outbound', orderId],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/orders/${orderId}/outbound`, { schema: outboundDetailSchema }),
    enabled: Boolean(orderId),
  });
}

export const isActive = (order: Order): boolean => order.lifecycle !== 'CANCELLED' && order.lifecycle !== 'DISPATCHED';

export function orderUnits(order: Pick<Order, 'lines'>) {
  const sum = (pick: (line: Order['lines'][number]) => number) => order.lines.reduce((total, line) => total + pick(line), 0);
  return {
    ordered: sum((line) => line.quantity),
    reserved: sum((line) => line.storage),
    picked: sum((line) => line.custody),
    dispatched: sum((line) => line.dispatched),
    deficit: sum((line) => line.deficit),
  };
}

export const FULFILMENT_STEPS = ['Ordered', 'Reserved', 'Released', 'Picked', 'Packed', 'Staged', 'Dispatched'] as const;
export type FulfilmentStep = (typeof FULFILMENT_STEPS)[number];

/**
 * How far an order has come, from its recorded lifecycle, picked custody and package status.
 * Null while or after a cancellation: goods then move backwards and no forward step applies.
 * For display only; the server decides which commands are allowed.
 */
export function reachedStep(order: Pick<Order, 'lifecycle' | 'lines'>, packageStatus: string | null | undefined): FulfilmentStep | null {
  switch (order.lifecycle) {
    case 'OPEN':
      return 'Ordered';
    case 'RESERVED':
      return 'Reserved';
    case 'DISPATCHED':
      return 'Dispatched';
    case 'RELEASED': {
      if (packageStatus === 'STAGED') return 'Staged';
      if (packageStatus === 'PACKED') return 'Packed';
      const { ordered, picked } = orderUnits(order);
      return picked > 0 && picked === ordered ? 'Picked' : 'Released';
    }
    default:
      return null;
  }
}
