import { acknowledgeStopSchema } from '@wms/contracts';
import { acknowledgeStopCommand } from '../recovery/recovery.commands.js';
import { custody } from '../outbound/outbound.service.js';
import {
  assignTaskSchema,
  cancelTaskSchema,
  closeShortTaskSchema,
  confirmTaskSchema,
  exceptionListQuerySchema,
  reportTaskExceptionSchema,
  resolveExceptionSchema,
  roleSchema,
  startTaskSchema,
  taskListQuerySchema,
} from '@wms/contracts';
import { Router, type Request } from 'express';
import type { DataSource } from 'typeorm';
import { readSnapshot } from '../../db/read-snapshot.js';
import { authenticate, requireWarehouseRole } from '../../plugins/authenticate.js';
import { AppError } from '../../plugins/errors.js';
import type { AuthService } from '../auth/auth.service.js';
import { commandHandler, uuidParam } from '../operations/command-route.js';
import type { CommandRunner } from '../operations/run-command.js';
import { findExceptionDto } from './exception.repository.js';
import {
  assignTaskCommand,
  cancelTaskCommand,
  closeShortTaskCommand,
  confirmTaskCommand,
  reportTaskExceptionCommand,
  resolveExceptionCommand,
  startTaskCommand,
  type TaskConfirmHandlers,
} from './task.commands.js';
import { listAssignees, listExceptions, listTasks, type Viewer } from './task.queries.js';
import { findTaskDto } from './task.repository.js';

/**
 * `/api/v1/warehouses/:warehouseId/{tasks,exceptions}`. Workers read only tasks assigned to them
 * (another worker's task is 404, not 403, so ids do not leak); managers read everything. Every
 * command route admits any active member and the kernel enforces the role and the assignee under
 * the warehouse lock (D-033). `confirmHandlers` are the per-type physical effects (inbound today).
 */
export function tasksRouter(
  dataSource: DataSource,
  auth: AuthService,
  cookieName: string,
  runner: CommandRunner,
  confirmHandlers: TaskConfirmHandlers,
): Router {
  const router = Router({ mergeParams: true });
  const manager = [authenticate(auth, cookieName), requireWarehouseRole(auth, ['MANAGER'])];
  const member = [authenticate(auth, cookieName), requireWarehouseRole(auth, roleSchema.options)];
  const warehouseId = (req: Request) => req.warehouseAccess!.warehouseId;
  const viewer = (req: Request): Viewer => ({ userId: req.auth!.userId, role: req.warehouseAccess!.role });
  const taskId = (req: Request) => uuidParam(req, 'taskId');
  const exceptionId = (req: Request) => uuidParam(req, 'exceptionId');

  router.get('/tasks', ...member, async (req, res) => {
    const query = taskListQuerySchema.parse(req.query);
    res.json(await readSnapshot(dataSource, (db) => listTasks(db, warehouseId(req), viewer(req), query)));
  });
  // Before `/tasks/:taskId`, which would otherwise 404 on the literal segment.
  router.get('/tasks/assignees', ...manager, async (req, res) => {
    res.json(await readSnapshot(dataSource, (db) => listAssignees(db, warehouseId(req))));
  });
  router.get('/tasks/:taskId', ...member, async (req, res) => {
    const id = taskId(req);
    const task = await readSnapshot(dataSource, (db) => findTaskDto(db, warehouseId(req), id));
    const who = viewer(req);
    if (!task || (who.role !== 'MANAGER' && task.assignee?.userId !== who.userId)) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found.');
    }
    res.json(task);
  });

  router.get('/tasks/:taskId/package', ...member, async(req,res)=>{
    const task = await readSnapshot(dataSource, async db=>{
      const task=await findTaskDto(db,warehouseId(req),taskId(req));
      const who=viewer(req);
      if(!task||!task.outbound||(who.role!=='MANAGER'&&task.assignee?.userId!==who.userId))throw new AppError(404,'NOT_FOUND','Task not found.');
      const rows=await custody({manager:db,warehouse:{id:warehouseId(req)}},task.outbound.orderId);
      return {packageCode:task.outbound.packageCode,custody:rows.map(b=>({balanceId:b.id,commitmentId:b.commitment_id,lotId:b.lot_id,skuCode:b.sku_code,batchCode:b.batch_code,expiryDate:b.expiry_date,locationId:b.location_id,locationCode:b.location_code,condition:b.condition,quantity:b.quantity}))};
    });res.json(task);
  });

  router.post('/tasks/:taskId/acknowledge-stop', ...member, commandHandler(runner,acknowledgeStopCommand,acknowledgeStopSchema,taskId));
  router.post('/tasks/:taskId/assign', ...member, commandHandler(runner, assignTaskCommand, assignTaskSchema, taskId));
  router.post('/tasks/:taskId/start', ...member, commandHandler(runner, startTaskCommand, startTaskSchema, taskId));
  router.post(
    '/tasks/:taskId/confirm',
    ...member,
    commandHandler(runner, confirmTaskCommand(confirmHandlers), confirmTaskSchema, taskId),
  );
  router.post(
    '/tasks/:taskId/report-exception',
    ...member,
    commandHandler(runner, reportTaskExceptionCommand, reportTaskExceptionSchema, taskId),
  );
  router.post('/tasks/:taskId/close-short', ...member, commandHandler(runner, closeShortTaskCommand, closeShortTaskSchema, taskId));
  router.post('/tasks/:taskId/cancel', ...member, commandHandler(runner, cancelTaskCommand, cancelTaskSchema, taskId));

  router.get('/exceptions', ...manager, async (req, res) => {
    const query = exceptionListQuerySchema.parse(req.query);
    res.json(await readSnapshot(dataSource, (db) => listExceptions(db, warehouseId(req), query)));
  });
  router.get('/exceptions/:exceptionId', ...manager, async (req, res) => {
    const id = exceptionId(req);
    const exception = await readSnapshot(dataSource, (db) => findExceptionDto(db, warehouseId(req), id));
    if (!exception) throw new AppError(404, 'NOT_FOUND', 'Exception not found.');
    res.json(exception);
  });
  router.post(
    '/exceptions/:exceptionId/resolve',
    ...member,
    commandHandler(runner, resolveExceptionCommand, resolveExceptionSchema, exceptionId),
  );

  return router;
}
