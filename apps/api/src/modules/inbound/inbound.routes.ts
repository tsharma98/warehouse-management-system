import {
  closeInboundOrderSchema,
  createInboundOrderSchema,
  createPutawayTaskSchema,
  createQcTaskSchema,
  identifyGoodsSchema,
  inboundOrderListQuerySchema,
  putawayDestinationQuerySchema,
  removeStockSchema,
  removeUnidentifiedSchema,
  reportUnexpectedGoodsSchema,
  roleSchema,
} from '@wms/contracts';
import { Router, type Request } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { readSnapshot } from '../../db/read-snapshot.js';
import { authenticate, requireWarehouseRole } from '../../plugins/authenticate.js';
import { AppError } from '../../plugins/errors.js';
import { localDate, type Clock } from '../../time.js';
import type { AuthService } from '../auth/auth.service.js';
import { commandHandler, uuidParam } from '../operations/command-route.js';
import type { CommandRunner } from '../operations/run-command.js';
import {
  closeInboundOrderCommand,
  createInboundOrderCommand,
  createPutawayTaskCommand,
  createQcTaskCommand,
  identifyGoodsCommand,
  removeStockCommand,
  removeUnidentifiedCommand,
  reportUnexpectedGoodsCommand,
} from './inbound.commands.js';
import { inboundOrderDetail, listInboundOrders, putawayDestinations } from './inbound.queries.js';

/**
 * Inbound (FR-002–FR-004): `/inbound-orders`, `/inbound/*` and the unidentified-goods
 * dispositions on `/exceptions/:id`. Reads are manager-only (workers see their work through
 * `/tasks`); command routes admit any member and the kernel enforces roles under the lock (D-033).
 */
export function inboundRouter(dataSource: DataSource, auth: AuthService, cookieName: string, runner: CommandRunner, clock: Clock): Router {
  const router = Router({ mergeParams: true });
  const manager = [authenticate(auth, cookieName), requireWarehouseRole(auth, ['MANAGER'])];
  const member = [authenticate(auth, cookieName), requireWarehouseRole(auth, roleSchema.options)];
  const warehouseId = (req: Request) => req.warehouseAccess!.warehouseId;
  const orderId = (req: Request) => uuidParam(req, 'orderId');
  const exceptionId = (req: Request) => uuidParam(req, 'exceptionId');

  async function businessDate(db: EntityManager, id: string): Promise<string> {
    const [warehouse] = await db.query<{ timezone: string }[]>(`SELECT timezone FROM wms.warehouses WHERE id = $1`, [id]);
    if (!warehouse) throw new AppError(404, 'NOT_FOUND', 'Warehouse not found.');
    return localDate(clock.now(), warehouse.timezone);
  }

  router.get('/inbound-orders', ...manager, async (req, res) => {
    const query = inboundOrderListQuerySchema.parse(req.query);
    res.json(await readSnapshot(dataSource, (db) => listInboundOrders(db, warehouseId(req), query)));
  });
  router.get('/inbound-orders/:orderId', ...manager, async (req, res) => {
    const id = orderId(req);
    res.json(await readSnapshot(dataSource, (db) => inboundOrderDetail(db, warehouseId(req), id)));
  });
  router.post('/inbound-orders', ...member, commandHandler(runner, createInboundOrderCommand, createInboundOrderSchema, () => 'inbound-orders'));
  router.post('/inbound-orders/:orderId/close', ...member, commandHandler(runner, closeInboundOrderCommand, closeInboundOrderSchema, orderId));
  router.post(
    '/inbound-orders/:orderId/unexpected-goods',
    ...member,
    commandHandler(runner, reportUnexpectedGoodsCommand, reportUnexpectedGoodsSchema, orderId),
  );

  router.post('/inbound/qc-tasks', ...member, commandHandler(runner, createQcTaskCommand, createQcTaskSchema, () => 'qc-tasks'));
  router.post('/inbound/putaway-tasks', ...member, commandHandler(runner, createPutawayTaskCommand, createPutawayTaskSchema, () => 'putaway-tasks'));
  router.get('/inbound/putaway-destinations', ...manager, async (req, res) => {
    const query = putawayDestinationQuerySchema.parse(req.query);
    res.json(
      await readSnapshot(dataSource, async (db) => {
        const id = warehouseId(req);
        return { items: await putawayDestinations(db, id, await businessDate(db, id), query.balanceId, query.quantity) };
      }),
    );
  });
  router.post(
    '/inbound/balances/:balanceId/remove',
    ...member,
    commandHandler(runner, removeStockCommand, removeStockSchema, (req) => uuidParam(req, 'balanceId')),
  );

  router.post('/exceptions/:exceptionId/identify', ...member, commandHandler(runner, identifyGoodsCommand, identifyGoodsSchema, exceptionId));
  router.post(
    '/exceptions/:exceptionId/remove-unidentified',
    ...member,
    commandHandler(runner, removeUnidentifiedCommand, removeUnidentifiedSchema, exceptionId),
  );

  return router;
}
