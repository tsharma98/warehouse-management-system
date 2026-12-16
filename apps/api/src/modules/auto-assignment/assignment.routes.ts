import { allocateTasksSchema, roleSchema, updateAssignmentSettingsSchema, updateAutoAvailabilitySchema, updateQualificationsSchema, updateZoneEquipmentSchema } from '@wms/contracts';
import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { readSnapshot } from '../../db/read-snapshot.js';
import { authenticate, requireWarehouseRole } from '../../plugins/authenticate.js';
import { AppError } from '../../plugins/errors.js';
import { localDate, type Clock } from '../../time.js';
import type { AuthService } from '../auth/auth.service.js';
import { commandHandler, uuidParam } from '../operations/command-route.js';
import type { CommandRunner, LockedWarehouse } from '../operations/run-command.js';
import { allocateTasksCommand, assignmentEngine, configureAssignmentCommand, setAutoAvailabilityCommand } from './assignment.service.js';
import { setQualificationsCommand, setZoneEquipmentCommand } from './qualifications.js';

export function assignmentRouter(dataSource: DataSource, auth: AuthService, cookieName: string, runner: CommandRunner, clock: Clock): Router {
  const router = Router({ mergeParams: true });
  const manager = [authenticate(auth, cookieName), requireWarehouseRole(auth, ['MANAGER'])];
  const member = [authenticate(auth, cookieName), requireWarehouseRole(auth, roleSchema.options)];
  const warehouseId = (req: Parameters<typeof uuidParam>[0]) => req.warehouseAccess!.warehouseId;
  router.get('/assignment', ...manager, async (req, res) => {
    res.json(await readSnapshot(dataSource, async db => {
      const [warehouse] = await db.query<LockedWarehouse[]>('SELECT id,code,timezone,currency FROM wms.warehouses WHERE id=$1', [warehouseId(req)]);
      if (!warehouse) throw new AppError(404, 'NOT_FOUND', 'Warehouse not found.');
      return assignmentEngine.overview({ manager: db, warehouse, businessDate: localDate(clock.now(), warehouse.timezone) });
    }));
  });
  router.post('/assignment/settings', ...member, commandHandler(runner, configureAssignmentCommand, updateAssignmentSettingsSchema, warehouseId));
  router.post('/assignment/members/:userId/availability', ...member, commandHandler(runner, setAutoAvailabilityCommand, updateAutoAvailabilitySchema, req => uuidParam(req, 'userId')));
  router.post('/assignment/members/:userId/qualifications', ...member, commandHandler(runner, setQualificationsCommand, updateQualificationsSchema, req => uuidParam(req, 'userId')));
  router.post('/assignment/zones/:zoneId/equipment', ...member, commandHandler(runner, setZoneEquipmentCommand, updateZoneEquipmentSchema, req => uuidParam(req, 'zoneId')));
  router.post('/assignment/allocate', ...member, commandHandler(runner, allocateTasksCommand, allocateTasksSchema, warehouseId));
  return router;
}
