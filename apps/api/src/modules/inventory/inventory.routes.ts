import { balanceListQuerySchema, inventorySummaryQuerySchema, lotListQuerySchema, movementListQuerySchema } from '@wms/contracts';
import { Router, type Request } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { readSnapshot } from '../../db/read-snapshot.js';
import { authenticate, requireWarehouseRole } from '../../plugins/authenticate.js';
import { AppError } from '../../plugins/errors.js';
import { localDate, type Clock } from '../../time.js';
import type { AuthService } from '../auth/auth.service.js';
import { inventorySummary, listBalances, listLots, listMovements } from './inventory.queries.js';

/**
 * Read-only inventory views (FR-005), manager-only: `/inventory/summary`, `/inventory/balances`,
 * `/inventory/movements` and `/lots`. Each response is computed in one read-only REPEATABLE READ
 * snapshot. There is deliberately no endpoint that writes stock: physical quantities change only
 * through the operational workflow commands (receipt, putaway, pick, dispatch, adjustment, ...).
 */
export function inventoryRouter(dataSource: DataSource, auth: AuthService, cookieName: string, clock: Clock): Router {
  const router = Router({ mergeParams: true });
  // Per-route guards: this router shares the `/warehouses/:warehouseId` prefix with other routers.
  const manager = [authenticate(auth, cookieName), requireWarehouseRole(auth, ['MANAGER'])];

  /** The warehouse id and its business date at the read instant (expiry: expiry ≤ date is expired). */
  async function scope(db: EntityManager, req: Request): Promise<{ warehouseId: string; businessDate: string }> {
    const warehouseId = req.warehouseAccess!.warehouseId;
    const [warehouse] = await db.query<{ timezone: string }[]>(`SELECT timezone FROM wms.warehouses WHERE id = $1`, [warehouseId]);
    if (!warehouse) throw new AppError(404, 'NOT_FOUND', 'Warehouse not found.');
    return { warehouseId, businessDate: localDate(clock.now(), warehouse.timezone) };
  }

  router.get('/inventory/summary', ...manager, async (req, res) => {
    const query = inventorySummaryQuerySchema.parse(req.query);
    res.json(
      await readSnapshot(dataSource, async (db) => {
        const { warehouseId, businessDate } = await scope(db, req);
        return inventorySummary(db, warehouseId, businessDate, query.skuId);
      }),
    );
  });

  router.get('/inventory/balances', ...manager, async (req, res) => {
    const query = balanceListQuerySchema.parse(req.query);
    res.json(
      await readSnapshot(dataSource, async (db) => {
        const { warehouseId, businessDate } = await scope(db, req);
        return listBalances(db, warehouseId, businessDate, query);
      }),
    );
  });

  router.get('/inventory/movements', ...manager, async (req, res) => {
    const query = movementListQuerySchema.parse(req.query);
    res.json(await readSnapshot(dataSource, async (db) => listMovements(db, (await scope(db, req)).warehouseId, query)));
  });

  router.get('/lots', ...manager, async (req, res) => {
    const query = lotListQuerySchema.parse(req.query);
    res.json(
      await readSnapshot(dataSource, async (db) => {
        const { warehouseId, businessDate } = await scope(db, req);
        return listLots(db, warehouseId, businessDate, query);
      }),
    );
  });

  return router;
}
