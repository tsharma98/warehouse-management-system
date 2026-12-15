import {
  createReplenishmentPolicySchema,
  roleSchema,
  setStorageRoleSchema,
  updateReplenishmentPolicySchema,
  updateReplenishmentSettingsSchema,
} from '@wms/contracts';
import { Router, type Request } from 'express';
import type { DataSource } from 'typeorm';
import { readSnapshot } from '../../db/read-snapshot.js';
import { authenticate, requireWarehouseRole } from '../../plugins/authenticate.js';
import type { Clock } from '../../time.js';
import type { AuthService } from '../auth/auth.service.js';
import { commandHandler, uuidParam } from '../operations/command-route.js';
import type { CommandRunner } from '../operations/run-command.js';
import { createPolicyCommand, setStorageRoleCommand, updatePolicyCommand, updateReplenishmentSettingsCommand } from './replenishment.config.js';
import { listPolicies, listStorageLocations, readSettings } from './replenishment.repository.js';

/** `/api/v1/warehouses/:warehouseId/replenishment/...`: manager reads and commands. */
export function replenishmentRouter(dataSource: DataSource, auth: AuthService, cookieName: string, runner: CommandRunner, _clock: Clock): Router {
  const router = Router({ mergeParams: true });
  const manager = [authenticate(auth, cookieName), requireWarehouseRole(auth, ['MANAGER'])];
  // Commands admit any member here; the kernel enforces the MANAGER role under the lock (D-033).
  const member = [authenticate(auth, cookieName), requireWarehouseRole(auth, roleSchema.options)];
  const warehouseId = (req: Request) => req.warehouseAccess!.warehouseId;

  router.get('/replenishment/settings', ...manager, async (req, res) => {
    res.json(await readSnapshot(dataSource, (db) => readSettings(db, warehouseId(req))));
  });
  router.get('/replenishment/locations', ...manager, async (req, res) => {
    res.json({ items: await readSnapshot(dataSource, (db) => listStorageLocations(db, warehouseId(req))) });
  });
  router.get('/replenishment/policies', ...manager, async (req, res) => {
    res.json({ items: await readSnapshot(dataSource, (db) => listPolicies(db, warehouseId(req))) });
  });
  router.post('/replenishment/settings', ...member,
    commandHandler(runner, updateReplenishmentSettingsCommand, updateReplenishmentSettingsSchema, () => 'replenishment-settings'));
  router.post('/replenishment/locations/:locationId/role', ...member,
    commandHandler(runner, setStorageRoleCommand, setStorageRoleSchema, (req) => uuidParam(req, 'locationId')));
  router.post('/replenishment/policies', ...member,
    commandHandler(runner, createPolicyCommand, createReplenishmentPolicySchema, () => 'replenishment-policy'));
  router.post('/replenishment/policies/:policyId', ...member,
    commandHandler(runner, updatePolicyCommand, updateReplenishmentPolicySchema, (req) => uuidParam(req, 'policyId')));
  return router;
}
