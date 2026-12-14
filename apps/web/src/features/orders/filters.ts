import { orderLifecycleSchema } from '@wms/contracts';
import type { OrderFilters } from './data';

export const ORDER_PAGE_SIZE = 50;
/** Limits of the order list endpoint. */
const MAX_OFFSET = 1_000_000;
export const MAX_ORDER_SEARCH = 64;

/** List filters from the page's address. Anything the server would refuse is ignored. */
export function orderFilters(params: URLSearchParams): OrderFilters {
  const held = params.get('held');
  const offset = params.get('offset') ?? '';
  return {
    lifecycle: orderLifecycleSchema.safeParse(params.get('lifecycle')).data,
    held: held === 'true' ? true : held === 'false' ? false : undefined,
    q: params.get('q')?.trim().slice(0, MAX_ORDER_SEARCH) || undefined,
    limit: ORDER_PAGE_SIZE,
    offset: /^\d{1,7}$/.test(offset) && Number(offset) <= MAX_OFFSET ? Number(offset) : 0,
  };
}

export type OrderFilterChange = Partial<Record<'lifecycle' | 'held' | 'q', string>> | { offset: number };

/** The address after a change. Changing a filter returns to the first page; empty values are dropped. */
export function changeOrderFilters(params: URLSearchParams, change: OrderFilterChange): URLSearchParams {
  const next = new URLSearchParams(params);
  if (!('offset' in change)) next.delete('offset');
  for (const [key, value] of Object.entries(change)) {
    if (value === '' || value === 0 || value === undefined) next.delete(key);
    else next.set(key, String(value));
  }
  return next;
}

/** Offset of the last page that has rows. */
export const lastPageOffset = (total: number, limit: number): number => Math.max(0, Math.ceil(total / limit) - 1) * limit;
