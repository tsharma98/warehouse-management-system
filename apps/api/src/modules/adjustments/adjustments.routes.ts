import { gainAdjustmentSchema, lossAdjustmentSchema, reconcileAdjustmentSchema, roleSchema } from '@wms/contracts';
import { Router } from 'express';
import type { DataSource } from 'typeorm';
import type { AuthService } from '../auth/auth.service.js';
import { authenticate, requireWarehouseRole } from '../../plugins/authenticate.js';
import { commandHandler } from '../operations/command-route.js';
import type { CommandDefinition, CommandRunner } from '../operations/run-command.js';
import { AppError } from '../../plugins/errors.js';
import { assertBackingWithinStock } from '../inventory/claims.js';
import { findBalance } from '../inventory/ledger.js';
import { gainAdjustmentCommand, lossAdjustmentCommand } from './adjustments.commands.js';
import { readSnapshot } from '../../db/read-snapshot.js';
import { locationLoad } from '../inventory/stock-state.js';
import type { z } from 'zod';
const reconcile: CommandDefinition<z.infer<typeof reconcileAdjustmentSchema>, unknown> = { name: 'adjustment.reconcile', roles: ['MANAGER'], reason: p => p.reason, async execute(ctx, p) {
        const b = await findBalance(ctx, p.balanceId);
        if (!b)
            throw new AppError(404, 'NOT_FOUND', 'Balance not found.');
        if (b.version !== p.expectedVersion)
            throw new AppError(409, 'STALE_VERSION', 'Balance changed. Verify it again.');
        if (p.observedQuantity !== b.quantity)
            throw new AppError(409, 'INVALID_TRANSITION', 'Record the verified count difference through an adjustment before reconciliation.');
        const load = await locationLoad(ctx.manager, ctx.warehouse.id, b.locationId);
        const [location] = await ctx.manager.query<{
            unit_capacity: number | null;
            max_weight_g: string | null;
            type: string;
        }[]>('SELECT unit_capacity,max_weight_g,type FROM wms.locations WHERE id=$1', [b.locationId]);
        if ((location!.unit_capacity !== null && load.effectiveUnits > BigInt(location!.unit_capacity)) || (location!.max_weight_g !== null && (load.effectiveGrams === null || load.effectiveGrams > BigInt(location!.max_weight_g))) || (location!.type === 'STORAGE' && (load.skuIds.size > 1 || (load.unidentifiedUnits > 0n && load.skuIds.size > 0))))
            throw new AppError(409, 'INVALID_TRANSITION', 'Resolve the physical placement violation before closing this exception.');
        const [incompatible] = await ctx.manager.query<unknown[]>(`SELECT 1 FROM wms.inventory_balances b JOIN wms.lots lt ON lt.id=b.lot_id JOIN wms.skus s ON s.id=lt.sku_id JOIN wms.locations l ON l.id=b.location_id WHERE b.location_id=$1 AND b.quantity>0 AND NOT(l.capabilities @> s.required_capabilities) LIMIT 1`, [b.locationId]);
        if (incompatible)
            throw new AppError(409, 'INCOMPATIBLE_LOCATION', 'Resolve incompatible placement before closing this exception.');
        const [e] = await ctx.manager.query<{
            id: string;
        }[]>("SELECT id FROM wms.exceptions WHERE id=$1 AND balance_id=$2 AND warehouse_id=$3 AND type='ADJUSTMENT_RECONCILIATION' AND status='OPEN'", [p.exceptionId, p.balanceId, ctx.warehouse.id]);
        if (!e)
            throw new AppError(404, 'NOT_FOUND', 'Adjustment exception not found.');
        const [claims] = await ctx.manager.query<{
            n: string;
        }[]>(`SELECT coalesce((SELECT sum(s) FROM wms.commitments WHERE source_balance_id=$1),0)+coalesce((SELECT sum(planned-confirmed-closed_short) FROM wms.tasks WHERE source_balance_id=$1 AND type<>'PICK' AND status IN ('OPEN','IN_PROGRESS','EXCEPTION')),0) AS n`, [b.id]);
        if (Number(claims?.n ?? 0) > b.quantity)
            throw new AppError(409, 'INSUFFICIENT_STOCK', 'Resolve unsupported task claims through the task workflow before unfreezing stock.');
        const [unsupportedPick] = await ctx.manager.query<unknown[]>(`SELECT 1 FROM wms.tasks t JOIN wms.commitments c ON c.id=t.commitment_id WHERE t.source_balance_id=$1 AND t.type='PICK' AND t.status IN ('OPEN','IN_PROGRESS','EXCEPTION') AND t.planned-t.confirmed-t.closed_short>c.s LIMIT 1`, [b.id]);
        if (unsupportedPick)
            throw new AppError(409, 'INVALID_TRANSITION', 'Resolve unsupported picking through its task workflow before unfreezing stock.');
        await ctx.manager.query("UPDATE wms.exceptions SET status='RESOLVED',resolved_at=$2,resolved_by_user_id=$3,resolution=$4::jsonb,version=version+1,updated_at=$2 WHERE id=$1", [e.id, ctx.now, ctx.actor.userId, JSON.stringify({ reason: p.reason, verifiedBalanceVersion: b.version })]);
        await assertBackingWithinStock(ctx, b.id);
        await ctx.audit({ entityType: 'exception', entityId: e.id, action: 'adjustment.reconcile', after: { balanceId: b.id, reason: p.reason } });
        return { outcome: 'APPLIED', result: { resolved: true } };
    } };
export function adjustmentsRouter(db: DataSource, auth: AuthService, cookie: string, runner: CommandRunner) {
    const r = Router({ mergeParams: true });
    const member = [authenticate(auth, cookie), requireWarehouseRole(auth, roleSchema.options)];
    const manager = [authenticate(auth, cookie), requireWarehouseRole(auth, ['MANAGER'])];
    r.post('/inventory/adjustments/gain', ...member, commandHandler(runner, gainAdjustmentCommand, gainAdjustmentSchema, () => 'gain'));
    r.post('/inventory/adjustments/loss', ...member, commandHandler(runner, lossAdjustmentCommand, lossAdjustmentSchema, p => lossAdjustmentSchema.parse(p.body).balanceId));
    r.post('/inventory/adjustments/reconcile', ...member, commandHandler(runner, reconcile, reconcileAdjustmentSchema, p => reconcileAdjustmentSchema.parse(p.body).exceptionId));
    r.get('/inventory/adjustments', ...manager, async (req, res) => { res.json(await readSnapshot(db, async (m) => ({ items: await m.query<Record<string, unknown>[]>(`SELECT m.id,m.type,m.quantity,m.source_balance_id,m.destination_balance_id,m.unit_cost_snapshot,m.created_at,o.reason,o.actor_user_id FROM wms.inventory_movements m JOIN wms.operations o ON o.id=m.operation_id WHERE m.warehouse_id=$1 AND m.type IN ('ADJUSTMENT_GAIN','ADJUSTMENT_LOSS') ORDER BY m.created_at DESC,m.id DESC LIMIT 200`, [req.warehouseAccess!.warehouseId]), exceptions: await m.query<Record<string, unknown>[]>("SELECT e.id,e.balance_id,e.location_id,e.observed,jsonb_build_object('id',b.id,'version',b.version,'quantity',b.quantity,'skuCode',s.code,'locationCode',l.code,'condition',b.condition) AS balance FROM wms.exceptions e JOIN wms.inventory_balances b ON b.id=e.balance_id JOIN wms.lots lt ON lt.id=b.lot_id JOIN wms.skus s ON s.id=lt.sku_id JOIN wms.locations l ON l.id=b.location_id WHERE e.warehouse_id=$1 AND e.type='ADJUSTMENT_RECONCILIATION' AND e.status='OPEN' ORDER BY e.created_at", [req.warehouseAccess!.warehouseId]) }))); });
    return r;
}
