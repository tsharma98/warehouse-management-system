import { roleSchema, uuidSchema } from '@wms/contracts';
import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { authenticate, requireWarehouseRole } from '../../plugins/authenticate.js';
import { AppError } from '../../plugins/errors.js';
import type { AuthService } from '../auth/auth.service.js';
import { findOperation, operationResponse } from './run-command.js';

/**
 * `GET /api/v1/warehouses/:warehouseId/operations/:key`: the caller's own committed operation for
 * a key, so a client that lost a response can learn the outcome without repeating physical work
 * (D-024). Requires an active membership of any role; another actor's key is indistinguishable
 * from an unused one. A 404 is not proof that the request failed: it may not have reached the
 * server, or may still be running. Retry it with the same key and payload.
 */
export function operationsRouter(dataSource: DataSource, auth: AuthService, cookieName: string): Router {
  const router = Router({ mergeParams: true });

  router.get(
    '/:key',
    authenticate(auth, cookieName),
    requireWarehouseRole(auth, roleSchema.options),
    async (req, res) => {
      const key = uuidSchema.safeParse(req.params.key);
      if (!key.success) throw new AppError(400, 'VALIDATION_FAILED', 'Invalid operation key.');
      const row = await findOperation(dataSource, req.warehouseAccess!.warehouseId, req.auth!.userId, key.data);
      if (!row) {
        throw new AppError(
          404,
          'NOT_FOUND',
          'No committed operation for this key. If the request may have been sent, retry it with the same key and payload.',
        );
      }
      res.json(operationResponse(row, true).body);
    },
  );

  return router;
}
