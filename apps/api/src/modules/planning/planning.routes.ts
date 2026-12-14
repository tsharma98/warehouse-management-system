import { planningQuerySchema, roleSchema, syntheticHistorySchema, updatePlanningSettingsSchema } from '@wms/contracts';
import { Router } from 'express';
import type { DataSource } from 'typeorm';
import type { Clock } from '../../time.js';
import { readSnapshot } from '../../db/read-snapshot.js';
import { authenticate, requireWarehouseRole } from '../../plugins/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import { commandHandler } from '../operations/command-route.js';
import type { CommandRunner } from '../operations/run-command.js';
import { replaceSynthetic, settings, updateSettings } from './planning.settings.js';
import { report } from './planning.report.js';
export function planningRouter(ds: DataSource, auth: AuthService, cookie: string, runner: CommandRunner, clock: Clock): Router {
    const router = Router({ mergeParams: true });
    const manager = [authenticate(auth, cookie), requireWarehouseRole(auth, ['MANAGER'])];
    const member = [authenticate(auth, cookie), requireWarehouseRole(auth, roleSchema.options)];
    router.get('/planning/settings', ...manager, async (req, res) => res.json(await readSnapshot(ds, db => settings(db, req.warehouseAccess!.warehouseId))));
    router.post('/planning/settings', ...member, commandHandler(runner, updateSettings, updatePlanningSettingsSchema, () => 'planning-settings'));
    router.post('/planning/synthetic-history', ...member, commandHandler(runner, replaceSynthetic, syntheticHistorySchema, () => 'synthetic-history'));
    // A combined endpoint lets the centre present mutually consistent forecast, finance and evidence.
    for (const path of ['/planning/report', '/planning/forecast', '/planning/workforce', '/intelligence/financials', '/intelligence/recommendations']) {
        router.get(path, ...manager, async (req, res) => {
            const query = planningQuerySchema.parse(req.query);
            const result = await readSnapshot(ds, db => report(db, req.warehouseAccess!.warehouseId, clock.now(), query));
            res.json(result);
        });
    }
    return router;
}
