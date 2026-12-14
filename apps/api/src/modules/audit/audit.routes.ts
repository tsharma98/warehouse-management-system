import { auditListQuerySchema, type AuditEvent } from '@wms/contracts';
import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { readSnapshot } from '../../db/read-snapshot.js';
import { authenticate, requireWarehouseRole } from '../../plugins/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';

interface AuditRow {
  id: string;
  created_at: Date;
  entity_type: string;
  entity_id: string;
  action: string;
  before: unknown;
  after: unknown;
  operation_id: string;
  command: string;
  outcome: AuditEvent['outcome'];
  reason: string | null;
  actor_user_id: string;
  display_name: string;
}

/** Read-only audit trail of one warehouse, newest first, for managers (FR-005, FR-012). */
export function auditRouter(dataSource: DataSource, auth: AuthService, cookieName: string): Router {
  const router = Router({ mergeParams: true });

  router.get('/audit', authenticate(auth, cookieName), requireWarehouseRole(auth, ['MANAGER']), async (req, res) => {
    const query = auditListQuerySchema.parse(req.query);
    const params = [req.warehouseAccess!.warehouseId, query.entityType ?? null, query.entityId ?? null];
    const from = `FROM wms.audit_events a
       JOIN wms.operations o ON o.id = a.operation_id
       JOIN wms.users u ON u.id = o.actor_user_id
      WHERE o.warehouse_id = $1 AND ($2::text IS NULL OR a.entity_type = $2) AND ($3::uuid IS NULL OR a.entity_id = $3)`;
    res.json(
      await readSnapshot(dataSource, async (db) => {
        const [count] = await db.query<{ n: number }[]>(`SELECT count(*)::int AS n ${from}`, params);
        const rows = await db.query<AuditRow[]>(
          `SELECT a.id, a.created_at, a.entity_type, a.entity_id, a.action, a.before, a.after, a.operation_id,
                  o.command, o.outcome, o.reason, o.actor_user_id, u.display_name
             ${from}
            ORDER BY a.created_at DESC, a.id DESC
            LIMIT $4 OFFSET $5`,
          [...params, query.limit, query.offset],
        );
        return {
          items: rows.map((row) => ({
            id: row.id,
            createdAt: row.created_at.toISOString(),
            entityType: row.entity_type,
            entityId: row.entity_id,
            action: row.action,
            before: row.before,
            after: row.after,
            operationId: row.operation_id,
            command: row.command,
            outcome: row.outcome,
            reason: row.reason,
            actor: { userId: row.actor_user_id, displayName: row.display_name },
          })),
          page: { limit: query.limit, offset: query.offset, total: count?.n ?? 0 },
        };
      }),
    );
  });

  return router;
}
