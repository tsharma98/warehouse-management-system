import { orderListSchema, orderSchema, outboundDetailSchema, type Order } from '@wms/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';
import { readAll } from '@/lib/read-all';
import { queryString, warehouseKey, warehousePath } from '../setup/data';

export type OutboundDetail = ReturnType<typeof outboundDetailSchema.parse>;

export interface OrderFilters {
  lifecycle?: Order['lifecycle'];
  /** A recorded hold reason is present (or absent). The server decides; nothing is inferred here. */
  held?: boolean;
  /** Part of the order code. */
  q?: string;
  limit: number;
  offset: number;
}

const fetchOrders = (warehouseId: string, filters: OrderFilters) => apiRequest(`${warehousePath(warehouseId)}/orders${queryString({ ...filters })}`, { schema: orderListSchema });

/** One page of the order list, newest first, filtered and counted by the server. */
export function useOrders(warehouseId: string, filters: OrderFilters) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'orders', filters],
    queryFn: () => fetchOrders(warehouseId, filters),
    placeholderData: keepPreviousData,
  });
}

const ACTIVE_STAGES = ['OPEN', 'RESERVED', 'RELEASED', 'CANCELLING'] as const;
export const ORDER_STAGES = [...ACTIVE_STAGES, 'DISPATCHED'] as const;

export interface OrderCounts {
  /** Orders with a recorded hold: the total of the list that `?held=true` opens. */
  held: number;
  active: number;
  stages: Record<(typeof ORDER_STAGES)[number], { total: number; held: number }>;
}

/** Totals over every order, from the server's `page.total`. Never counted from a page of the list. */
export function useOrderCounts(warehouseId: string) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'order-counts'],
    queryFn: async (): Promise<OrderCounts> => {
      const count = async (filters: Pick<OrderFilters, 'lifecycle' | 'held'>) => (await fetchOrders(warehouseId, { ...filters, limit: 1, offset: 0 })).page.total;
      const [held, dispatched, ...active] = await Promise.all([
        count({ held: true }),
        count({ lifecycle: 'DISPATCHED' }),
        ...ACTIVE_STAGES.flatMap((lifecycle) => [count({ lifecycle }), count({ lifecycle, held: true })]),
      ]);
      const stage = (index: number) => ({ total: active[index * 2]!, held: active[index * 2 + 1]! });
      const stages = { OPEN: stage(0), RESERVED: stage(1), RELEASED: stage(2), CANCELLING: stage(3), DISPATCHED: { total: dispatched, held: 0 } };
      return { held, active: ACTIVE_STAGES.reduce((sum, lifecycle) => sum + stages[lifecycle].total, 0), stages };
    },
  });
}

/** Every order on hold or being cancelled, each once. Read to the end, so none is left out unseen. */
export function useWaitingOrders(warehouseId: string) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'waiting-orders'],
    queryFn: async () => {
      const lists = await Promise.all(['held=true', 'lifecycle=CANCELLING'].map((filter) => readAll(`${warehousePath(warehouseId)}/orders?${filter}`, orderListSchema)));
      return { items: [...new Map(lists.flatMap((list) => list.items).map((order) => [order.id, order])).values()], complete: lists.every((list) => list.complete) };
    },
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
