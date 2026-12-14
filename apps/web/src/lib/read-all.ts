import type { Page } from '@wms/contracts';
import { apiRequest, type Parser } from './api';

export interface FullList<T> {
  items: T[];
  total: number;
  /** False when the list was longer than the reading limit: say so instead of showing a total. */
  complete: boolean;
}

const PAGE_SIZE = 200;
const MAX_PAGES = 10;

/** Reads a paged list to its end (at most 2,000 entries). `path` already has its filters. */
export async function readAll<T extends { id: string }>(path: string, schema: Parser<{ items: T[]; page: Page }>): Promise<FullList<T>> {
  // By id: an entry that moves to the next page while reading is not counted twice.
  const items = new Map<string, T>();
  let total = 0;
  let read = 0;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const list = await apiRequest(`${path}${path.includes('?') ? '&' : '?'}limit=${PAGE_SIZE}&offset=${read}`, { schema });
    for (const item of list.items) items.set(item.id, item);
    total = list.page.total;
    read += list.items.length;
    if (list.items.length === 0 || read >= total) break;
  }
  return { items: [...items.values()], total, complete: items.size >= total };
}
