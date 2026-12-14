import type { OrderList, OrderListQuery } from '@wms/contracts';
import type { EntityManager } from 'typeorm';
import { toSafeInteger } from '../../db/numbers.js';
import type { CommandContext } from '../operations/run-command.js';
import { orderWithEligibility } from './orders.service.js';

/** Page, count and existing order DTOs all use the caller's read-only repeatable-read snapshot. */
export async function listOrders(
  ctx: Pick<CommandContext, 'manager' | 'warehouse' | 'businessDate'>,
  query: OrderListQuery,
): Promise<OrderList> {
  const db: EntityManager = ctx.manager;
  const params: unknown[] = [ctx.warehouse.id];
  const where = ['warehouse_id = $1'];
  if (query.lifecycle) where.push(`lifecycle = $${params.push(query.lifecycle)}`);
  if (query.held !== undefined) where.push(`reserve_failed_reason IS ${query.held ? 'NOT NULL' : 'NULL'}`);
  if (query.q) {
    const pattern = `%${query.q.replace(/[\\%_]/g, match => `\\${match}`)}%`;
    where.push(`code ILIKE $${params.push(pattern)}`);
  }
  const filter = where.join(' AND ');
  const [count] = await db.query<{ n: string }[]>(`SELECT count(*)::text AS n FROM wms.orders WHERE ${filter}`, params);
  const rows = await db.query<{ id: string }[]>(
    `SELECT id FROM wms.orders WHERE ${filter}
     ORDER BY created_at DESC, id ASC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  const items = [];
  for (const row of rows) items.push(await orderWithEligibility(ctx, row.id));
  return { items, page: { limit: query.limit, offset: query.offset, total: toSafeInteger(count!.n) } };
}
