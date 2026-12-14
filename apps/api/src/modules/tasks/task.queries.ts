import type { Assignee, ExceptionList, Role, TaskList, TaskListQuery, exceptionListQuerySchema } from '@wms/contracts';
import type { EntityManager } from 'typeorm';
import type { z } from 'zod';
import { EXCEPTION_DTO_SQL, toExceptionDto, type ExceptionDtoRow } from './exception.repository.js';
import { TASK_DTO_SQL, toTaskDto, type TaskDtoRow } from './task.repository.js';

/**
 * Task and exception reads, in one read-only snapshot each (route). A worker sees only tasks
 * assigned to them (role matrix, REQUIREMENTS §8); managers see every task and exception.
 */
type Queryable = Pick<EntityManager, 'query'>;

export interface Viewer {
  userId: string;
  role: Role;
}

export async function listTasks(db: Queryable, warehouseId: string, viewer: Viewer, query: TaskListQuery): Promise<TaskList> {
  const filters: string[] = [];
  const params: unknown[] = [warehouseId];
  const add = (sql: (n: number) => string, value: unknown) => {
    params.push(value);
    filters.push(sql(params.length));
  };
  if (viewer.role !== 'MANAGER' || query.mine) add((n) => `t.assignee_user_id = $${n}`, viewer.userId);
  else if (query.assigneeUserId) add((n) => `t.assignee_user_id = $${n}`, query.assigneeUserId);
  if (query.status === 'ACTIVE') filters.push(`t.status IN ('OPEN', 'IN_PROGRESS', 'EXCEPTION')`);
  else if (query.status) add((n) => `t.status = $${n}`, query.status);
  if (query.type) add((n) => `t.type = $${n}`, query.type);
  if (query.inboundOrderId) add((n) => `il.inbound_order_id = $${n}`, query.inboundOrderId);
  const where = filters.map((filter) => ` AND ${filter}`).join('');

  const [count] = await db.query<{ n: number }[]>(`SELECT count(*)::int AS n FROM (${TASK_DTO_SQL}${where}) counted`, params);
  const rows = await db.query<TaskDtoRow[]>(
    `${TASK_DTO_SQL}${where}
      ORDER BY CASE t.status WHEN 'IN_PROGRESS' THEN 0 WHEN 'EXCEPTION' THEN 1 WHEN 'OPEN' THEN 2 ELSE 3 END,
               CASE WHEN t.status IN ('COMPLETED', 'CANCELLED') THEN t.updated_at END DESC NULLS LAST,
               t.created_at, t.id
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  return { items: rows.map(toTaskDto), page: { limit: query.limit, offset: query.offset, total: count?.n ?? 0 } };
}

/** Active members a task may be assigned to (managers may self-assign, BP-18). */
export async function listAssignees(db: Queryable, warehouseId: string): Promise<{ items: Assignee[] }> {
  const rows = await db.query<{ user_id: string; display_name: string; role: Role }[]>(
    `SELECT u.id AS user_id, u.display_name, m.role
       FROM wms.warehouse_memberships m JOIN wms.users u ON u.id = m.user_id
      WHERE m.warehouse_id = $1 AND m.active AND u.active
      ORDER BY m.role DESC, u.display_name, u.id`,
    [warehouseId],
  );
  return { items: rows.map((row) => ({ userId: row.user_id, displayName: row.display_name, role: row.role })) };
}

export async function listExceptions(
  db: Queryable,
  warehouseId: string,
  query: z.infer<typeof exceptionListQuerySchema>,
): Promise<ExceptionList> {
  const filters: string[] = [];
  const params: unknown[] = [warehouseId];
  const add = (sql: (n: number) => string, value: unknown) => {
    params.push(value);
    filters.push(sql(params.length));
  };
  if (query.status) add((n) => `e.status = $${n}`, query.status);
  if (query.type) add((n) => `e.type = $${n}`, query.type);
  if (query.inboundOrderId) add((n) => `e.inbound_order_id = $${n}`, query.inboundOrderId);
  const where = filters.map((filter) => ` AND ${filter}`).join('');
  const [count] = await db.query<{ n: number }[]>(`SELECT count(*)::int AS n FROM (${EXCEPTION_DTO_SQL}${where}) counted`, params);
  const rows = await db.query<ExceptionDtoRow[]>(
    `${EXCEPTION_DTO_SQL}${where} ORDER BY e.status, e.created_at DESC, e.id
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, query.offset],
  );
  return { items: rows.map(toExceptionDto), page: { limit: query.limit, offset: query.offset, total: count?.n ?? 0 } };
}
