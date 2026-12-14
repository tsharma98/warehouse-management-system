import { planningSettingsSchema, type PlanningSettings, type updatePlanningSettingsSchema, type syntheticHistorySchema } from '@wms/contracts';
import type { z } from 'zod';
import type { EntityManager } from 'typeorm';
import { AppError } from '../../plugins/errors.js';
import type { CommandDefinition } from '../operations/run-command.js';
export async function settings(db: EntityManager, id: string): Promise<PlanningSettings> {
    const [r] = await db.query<Record<string, unknown>[]>('SELECT * FROM wms.warehouses WHERE id=$1', [id]);
    if (!r)
        throw new AppError(404, 'NOT_FOUND', 'Warehouse not found.');
    return planningSettingsSchema.parse({ version: r.planning_version, lookbackDays: r.lookback_days, horizonDays: r.horizon_days, upliftPct: r.uplift_pct, nearExpiryDays: r.near_expiry_days, historyStartDate: r.history_start_date, productiveHoursPerDay: r.productive_hours_per_day, availableWorkers: r.available_workers, receivingRate: r.receiving_rate, putawayRate: r.putaway_rate, pickingRate: r.picking_rate, packingRate: r.packing_rate, hourlyLabourCost: r.hourly_labour_cost, currency: r.currency });
}
export const updateSettings: CommandDefinition<z.infer<typeof updatePlanningSettingsSchema>, PlanningSettings> = {
    name: 'planning.configure', roles: ['MANAGER'],
    async execute(ctx, p) {
        const before = await settings(ctx.manager, ctx.warehouse.id);
        if (before.version !== p.expectedVersion)
            throw new AppError(409, 'STALE_VERSION', 'Settings changed. Reload before saving.');
        if (p.historyStartDate && p.historyStartDate > ctx.businessDate)
            throw new AppError(400, 'VALIDATION_FAILED', 'History coverage cannot start in the future.');
        await ctx.manager.query(`UPDATE wms.warehouses SET planning_version=planning_version+1,lookback_days=$2,horizon_days=$3,uplift_pct=$4,near_expiry_days=$5,history_start_date=$6,productive_hours_per_day=$7,available_workers=$8,receiving_rate=$9,putaway_rate=$10,picking_rate=$11,packing_rate=$12,hourly_labour_cost=$13,currency=$14,updated_at=$15 WHERE id=$1`, [ctx.warehouse.id, p.lookbackDays, p.horizonDays, p.upliftPct, p.nearExpiryDays, p.historyStartDate, p.productiveHoursPerDay, p.availableWorkers, p.receivingRate, p.putawayRate, p.pickingRate, p.packingRate, p.hourlyLabourCost, p.currency, ctx.now]);
        const result = await settings(ctx.manager, ctx.warehouse.id);
        await ctx.audit({ entityType: 'warehouse', entityId: ctx.warehouse.id, action: 'planning.configured', before, after: result });
        return { outcome: 'APPLIED', result };
    },
};
export const replaceSynthetic: CommandDefinition<z.infer<typeof syntheticHistorySchema>, {
    rows: number;
}> = {
    name: 'planning.synthetic-history', roles: ['MANAGER'],
    async execute(ctx, p) {
        if (p.coverageStart > p.coverageEnd || p.coverageEnd >= ctx.businessDate || p.rows.some(r => r.date < p.coverageStart || r.date > p.coverageEnd))
            throw new AppError(400, 'VALIDATION_FAILED', 'Synthetic coverage must be completed days and include every supplied row.');
        const seen = new Set<string>();
        for (const r of p.rows) {
            const key = `${r.date}/${r.skuId}/${r.orderKey}`;
            if (seen.has(key))
                throw new AppError(400, 'VALIDATION_FAILED', 'Duplicate synthetic demand row.');
            seen.add(key);
            const [sku] = await ctx.manager.query<{
                id: string;
            }[]>('SELECT id FROM wms.skus WHERE warehouse_id=$1 AND id=$2', [ctx.warehouse.id, r.skuId]);
            if (!sku)
                throw new AppError(404, 'NOT_FOUND', 'Synthetic SKU not found in this warehouse.');
        }
        for (const r of p.rows)
            await ctx.manager.query('INSERT INTO wms.synthetic_demand(warehouse_id,operation_id,demand_date,sku_id,order_key,units) VALUES($1,$2,$3,$4,$5,$6)', [ctx.warehouse.id, ctx.operationId, r.date, r.skuId, r.orderKey, r.units]);
        await ctx.manager.query('UPDATE wms.warehouses SET synthetic_start_date=$2,synthetic_end_date=$3,synthetic_operation_id=$5,planning_version=planning_version+1,updated_at=$4 WHERE id=$1', [ctx.warehouse.id, p.coverageStart, p.coverageEnd, ctx.now, ctx.operationId]);
        await ctx.audit({ entityType: 'warehouse', entityId: ctx.warehouse.id, action: 'planning.synthetic-history-replaced', after: p });
        return { outcome: 'APPLIED', result: { rows: p.rows.length } };
    },
};
