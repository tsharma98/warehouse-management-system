import type { WarehouseResponse } from '@wms/contracts';
import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { WarehouseEntity } from '../../db/entities.js';
import type { AuthService } from '../auth/auth.service.js';
import { authenticate, requireWarehouseRole } from '../../plugins/authenticate.js';
import { AppError } from '../../plugins/errors.js';

/**
 * Warehouse settings are manager information (role matrix, REQUIREMENTS §8): workers and
 * non-members are refused server-side. The manager shell reads this endpoint.
 */
export function warehouseRouter(dataSource: DataSource, auth: AuthService, cookieName: string): Router {
  const router = Router();
  const warehouses = dataSource.getRepository(WarehouseEntity);

  router.get('/:warehouseId', authenticate(auth, cookieName), requireWarehouseRole(auth, ['MANAGER']), async (req, res) => {
    const warehouse = await warehouses.findOneBy({ id: req.warehouseAccess!.warehouseId });
    if (!warehouse) throw new AppError(404, 'NOT_FOUND', 'Warehouse not found.');
    const body: WarehouseResponse = {
      id: warehouse.id,
      code: warehouse.code,
      name: warehouse.name,
      timezone: warehouse.timezone,
      currency: warehouse.currency,
    };
    res.json(body);
  });

  return router;
}
