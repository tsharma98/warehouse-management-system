import {
  createLocationSchema,
  createSkuSchema,
  createZoneSchema,
  locationListQuerySchema,
  roleSchema,
  skuListQuerySchema,
  updateLocationSchema,
  updateSkuSchema,
  updateZoneSchema,
} from '@wms/contracts';
import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { readSnapshot } from '../../db/read-snapshot.js';
import { authenticate, requireWarehouseRole } from '../../plugins/authenticate.js';
import { AppError } from '../../plugins/errors.js';
import type { AuthService } from '../auth/auth.service.js';
import { commandHandler, uuidParam } from '../operations/command-route.js';
import type { CommandRunner } from '../operations/run-command.js';
import {
  createLocationCommand,
  createSkuCommand,
  createZoneCommand,
  updateLocationCommand,
  updateSkuCommand,
  updateZoneCommand,
} from './catalog.commands.js';
import { getLocation, getSku, listLocations, listSkus, listZones } from './catalog.queries.js';

/**
 * `/api/v1/warehouses/:warehouseId/{zones,locations,skus}`. Reads are manager-only (master data is
 * manager information; workers get task-scoped views from the task slices). Commands pass any
 * active member to the kernel, which enforces the MANAGER role under the warehouse lock.
 */
export function catalogRouter(dataSource: DataSource, auth: AuthService, cookieName: string, runner: CommandRunner): Router {
  const router = Router({ mergeParams: true });
  const manager = [authenticate(auth, cookieName), requireWarehouseRole(auth, ['MANAGER'])];
  const member = [authenticate(auth, cookieName), requireWarehouseRole(auth, roleSchema.options)];
  const warehouseId = (req: { warehouseAccess?: { warehouseId: string } }) => req.warehouseAccess!.warehouseId;

  router.get('/zones', ...manager, async (req, res) => {
    res.json(await readSnapshot(dataSource, (db) => listZones(db, warehouseId(req))));
  });
  router.post('/zones', ...member, commandHandler(runner, createZoneCommand, createZoneSchema, () => 'zones'));
  router.put('/zones/:zoneId', ...member, commandHandler(runner, updateZoneCommand, updateZoneSchema, (req) => uuidParam(req, 'zoneId')));

  router.get('/locations', ...manager, async (req, res) => {
    const query = locationListQuerySchema.parse(req.query);
    res.json(await readSnapshot(dataSource, (db) => listLocations(db, warehouseId(req), query)));
  });
  router.get('/locations/:locationId', ...manager, async (req, res) => {
    const id = uuidParam(req, 'locationId');
    const location = await readSnapshot(dataSource, (db) => getLocation(db, warehouseId(req), id));
    if (!location) throw new AppError(404, 'NOT_FOUND', 'Location not found.');
    res.json(location);
  });
  router.post('/locations', ...member, commandHandler(runner, createLocationCommand, createLocationSchema, () => 'locations'));
  router.put(
    '/locations/:locationId',
    ...member,
    commandHandler(runner, updateLocationCommand, updateLocationSchema, (req) => uuidParam(req, 'locationId')),
  );

  router.get('/skus', ...manager, async (req, res) => {
    const query = skuListQuerySchema.parse(req.query);
    res.json(await readSnapshot(dataSource, (db) => listSkus(db, warehouseId(req), query)));
  });
  router.get('/skus/:skuId', ...manager, async (req, res) => {
    const id = uuidParam(req, 'skuId');
    const sku = await readSnapshot(dataSource, (db) => getSku(db, warehouseId(req), id));
    if (!sku) throw new AppError(404, 'NOT_FOUND', 'SKU not found.');
    res.json(sku);
  });
  router.post('/skus', ...member, commandHandler(runner, createSkuCommand, createSkuSchema, () => 'skus'));
  router.put('/skus/:skuId', ...member, commandHandler(runner, updateSkuCommand, updateSkuSchema, (req) => uuidParam(req, 'skuId')));

  return router;
}
