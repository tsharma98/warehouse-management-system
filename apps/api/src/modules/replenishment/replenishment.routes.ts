import {
  createReplenishmentPolicySchema,
  roleSchema,
  runReplenishmentPlanSchema,
  setStorageRoleSchema,
  updateReplenishmentPolicySchema,
  updateReplenishmentSettingsSchema,
  type ReplenishmentOverview,
  type ReplenishmentPlan,
  type RunReplenishmentPlan,
} from '@wms/contracts';
import { Router, type Request } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { readSnapshot } from '../../db/read-snapshot.js';
import { authenticate, requireWarehouseRole } from '../../plugins/authenticate.js';
import { AppError } from '../../plugins/errors.js';
import { localDate, type Clock } from '../../time.js';
import type { AuthService } from '../auth/auth.service.js';
import { commandHandler, uuidParam } from '../operations/command-route.js';
import type { CommandDefinition, CommandRunner } from '../operations/run-command.js';
import { TASK_DTO_SQL, toTaskDto, type TaskDtoRow } from '../tasks/task.repository.js';
import { createPolicyCommand, setStorageRoleCommand, updatePolicyCommand, updateReplenishmentSettingsCommand } from './replenishment.config.js';
import { applyPlan, evaluatePlan, planAuditSummary } from './replenishment.planner.js';
import { listPolicies, listStorageLocations, listWaitingOrders, pickingStrategy, readSettings } from './replenishment.repository.js';

/**
 * Manager: run planning now (all enabled policies, or one SKU's). Refused for DIRECT warehouses.
 * Planning is idempotent per key like every command; a new key re-evaluates and, because incoming
 * work is counted, never duplicates work that already covers the need.
 */
export const runPlanCommand: CommandDefinition<RunReplenishmentPlan, ReplenishmentPlan> = {
  name: 'replenishment.plan',
  roles: ['MANAGER'],
  async execute(ctx, payload) {
    if ((await pickingStrategy(ctx.manager, ctx.warehouse.id)) !== 'DEDICATED') {
      throw new AppError(409, 'INVALID_TRANSITION', 'The warehouse uses direct picking. Enable dedicated picking first.');
    }
    const plan = await applyPlan(ctx, { skuIds: payload.skuId ? [payload.skuId] : null }, 'MANAGER');
    await ctx.audit({ entityType: 'warehouse', entityId: ctx.warehouse.id, action: 'replenishment.plan', after: { cause: 'MANAGER', automatic: false, ...planAuditSummary(plan) } });
    return { outcome: 'APPLIED', result: plan };
  },
};

async function businessDate(db: EntityManager, warehouseId: string, clock: Clock): Promise<{ date: string; now: Date }> {
  const [row] = await db.query<{ timezone: string }[]>(`SELECT timezone FROM wms.warehouses WHERE id = $1`, [warehouseId]);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Warehouse not found.');
  const now = clock.now();
  return { date: localDate(now, row.timezone), now };
}

/** One consistent snapshot of configuration, live planning state, work and waiting orders. */
async function overview(db: EntityManager, warehouseId: string, clock: Clock): Promise<ReplenishmentOverview> {
  const { date, now } = await businessDate(db, warehouseId, clock);
  const taskRows = await db.query<TaskDtoRow[]>(
    `${TASK_DTO_SQL} AND t.type = 'REPLENISHMENT'
       AND (t.status IN ('OPEN', 'IN_PROGRESS', 'EXCEPTION') OR t.updated_at >= $2::timestamptz - interval '7 days')
     ORDER BY CASE t.status WHEN 'EXCEPTION' THEN 0 WHEN 'IN_PROGRESS' THEN 1 WHEN 'OPEN' THEN 2 ELSE 3 END, t.created_at DESC, t.id
     LIMIT 200`,
    [warehouseId, now],
  );
  return {
    settings: await readSettings(db, warehouseId),
    locations: await listStorageLocations(db, warehouseId),
    policies: await listPolicies(db, warehouseId),
    plan: await evaluatePlan({ db, warehouseId, businessDate: date, now }, { skuIds: null }),
    tasks: taskRows.map(toTaskDto),
    waitingOrders: await listWaitingOrders(db, warehouseId),
  };
}

/** `/api/v1/warehouses/:warehouseId/replenishment/...`: manager reads and commands. */
export function replenishmentRouter(dataSource: DataSource, auth: AuthService, cookieName: string, runner: CommandRunner, clock: Clock): Router {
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
  router.get('/replenishment', ...manager, async (req, res) => {
    res.json(await readSnapshot(dataSource, (db) => overview(db, warehouseId(req), clock)));
  });
  router.get('/replenishment/plan', ...manager, async (req, res) => {
    res.json(await readSnapshot(dataSource, async (db) => {
      const { date, now } = await businessDate(db, warehouseId(req), clock);
      return evaluatePlan({ db, warehouseId: warehouseId(req), businessDate: date, now }, { skuIds: null });
    }));
  });
  router.post('/replenishment/settings', ...member,
    commandHandler(runner, updateReplenishmentSettingsCommand, updateReplenishmentSettingsSchema, () => 'replenishment-settings'));
  router.post('/replenishment/locations/:locationId/role', ...member,
    commandHandler(runner, setStorageRoleCommand, setStorageRoleSchema, (req) => uuidParam(req, 'locationId')));
  router.post('/replenishment/policies', ...member,
    commandHandler(runner, createPolicyCommand, createReplenishmentPolicySchema, () => 'replenishment-policy'));
  router.post('/replenishment/policies/:policyId', ...member,
    commandHandler(runner, updatePolicyCommand, updateReplenishmentPolicySchema, (req) => uuidParam(req, 'policyId')));
  router.post('/replenishment/plan', ...member, commandHandler(runner, runPlanCommand, runReplenishmentPlanSchema, () => 'replenishment-plan'));
  return router;
}
