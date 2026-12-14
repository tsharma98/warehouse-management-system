import type { GainAdjustment, LossAdjustment } from '@wms/contracts';
import { AppError } from '../../plugins/errors.js';
import type { CommandContext, CommandDefinition } from '../operations/run-command.js';
import { addStock, createAdjustmentLayer, findBalance, removeStock } from '../inventory/ledger.js';
import { shiftCommitment } from '../inventory/commitments.js';
import { assertBackingWithinStock } from '../inventory/claims.js';
import { assertPlacement } from '../inventory/placement.js';
import { markOrder } from '../orders/orders.service.js';
import { finalizeCancellation } from '../recovery/recovery.commands.js';
export const gainAdjustmentCommand: CommandDefinition<GainAdjustment, unknown> = { name: 'adjustment.gain', roles: ['MANAGER'], reason: p => p.reason, async execute(ctx, p) {
        const [sku] = await ctx.manager.query<{
            active: boolean;
            batch_tracked: boolean;
            expiry_tracked: boolean;
        }[]>('SELECT active,batch_tracked,expiry_tracked FROM wms.skus WHERE id=$1 AND warehouse_id=$2', [p.skuId, ctx.warehouse.id]);
        if (!sku)
            throw new AppError(404, 'NOT_FOUND', 'SKU not found.');
        if (!sku.active)
            throw new AppError(409, 'INVALID_TRANSITION', 'SKU is inactive.');
        // Batch metadata for adjustment gains is explicitly required by the owner, including expiry-controlled SKUs.
        if (sku.batch_tracked && !p.batchCode)
            throw new AppError(400, 'VALIDATION_FAILED', 'Batch metadata is required.');
        const condition = sku.expiry_tracked && !p.expiryDate ? 'RESTRICTED' : 'ACCEPTED';
        const lot = await createAdjustmentLayer(ctx, { skuId: p.skuId, batchCode: p.batchCode, expiryDate: p.expiryDate, receivedAt: p.receivedAt ? new Date(p.receivedAt) : null, discoveredAt: new Date(p.discoveredAt) });
        // A real authorized gain is recorded even if placement is physically invalid: explicit exception and blocked destination.
        let violation: string | null = null;
        try {
            await assertPlacement(ctx, { locationId: p.locationId, skuId: p.skuId, quantity: p.quantity, mode: 'NEW_CLAIM' });
        }
        catch (e) {
            if (!(e instanceof AppError) || e.status === 404)
                throw e;
            violation = e.message;
        }
        const { movement, balance } = await addStock(ctx, { type: 'ADJUSTMENT_GAIN', to: { locationId: p.locationId, lotId: lot.id, condition: violation ? 'RESTRICTED' : condition, commitmentId: null }, quantity: p.quantity });
        if (violation) {
            await freeze(ctx, balance.id, p.locationId, violation, true);
        }
        await ctx.audit({ entityType: 'adjustment', entityId: movement.id, action: 'adjustment.gain', after: { ...p, lotId: lot.id, condition: violation ? 'RESTRICTED' : condition, violation } });
        return { outcome: 'APPLIED', result: { movementId: movement.id, balanceId: balance.id, quantity: p.quantity, direction: 'GAIN', frozen: Boolean(violation) } };
    } };
async function freeze(ctx: CommandContext, balanceId: string, locationId: string, reason: string, block = false) {
    const [existing] = await ctx.manager.query<{
        id: string;
    }[]>("SELECT id FROM wms.exceptions WHERE balance_id=$1 AND type='ADJUSTMENT_RECONCILIATION' AND status='OPEN'", [balanceId]);
    let id = existing?.id;
    if (!id) {
        const [row] = await ctx.manager.query<{
            id: string;
        }[]>(`INSERT INTO wms.exceptions(warehouse_id,type,location_id,balance_id,observed,created_at,updated_at) VALUES($1,'ADJUSTMENT_RECONCILIATION',$2,$3,$4::jsonb,$5,$5) RETURNING id`, [ctx.warehouse.id, locationId, balanceId, JSON.stringify({ reason }), ctx.now]);
        id = row!.id;
        await ctx.audit({ entityType: 'exception', entityId: id, action: 'adjustment.freeze', after: { balanceId, reason } });
    }
    if (block) {
        await ctx.manager.query('UPDATE wms.locations SET blocked=true,version=version+1,updated_at=$2 WHERE id=$1', [locationId, ctx.now]);
        await ctx.audit({ entityType: 'location', entityId: locationId, action: 'adjustment.block', after: { reason } });
    }
    return id;
}
export const lossAdjustmentCommand: CommandDefinition<LossAdjustment, unknown> = { name: 'adjustment.loss', roles: ['MANAGER'], reason: p => p.reason, async execute(ctx, p) {
        const balance = await findBalance(ctx, p.balanceId);
        if (!balance)
            throw new AppError(404, 'NOT_FOUND', 'Balance not found.');
        if (balance.version !== p.expectedVersion)
            throw new AppError(409, 'STALE_VERSION', 'Stock changed. Verify the balance again before adjusting.');
        const [cost] = await ctx.manager.query<{
            unit_cost: string | null;
        }[]>('SELECT s.unit_cost FROM wms.lots l JOIN wms.skus s ON s.id=l.sku_id WHERE l.id=$1', [balance.lotId]);
        const movement = await removeStock(ctx, { type: 'ADJUSTMENT_LOSS', fromBalanceId: balance.id, quantity: p.quantity, unitCostSnapshot: cost?.unit_cost ?? null });
        const affected = new Set<string>();
        if (balance.commitmentId) {
            await shiftCommitment(ctx, { commitmentId: balance.commitmentId, from: 'F', to: 'D', quantity: p.quantity });
            const [o] = await ctx.manager.query<{
                order_id: string;
            }[]>('SELECT l.order_id FROM wms.commitments c JOIN wms.order_lines l ON l.id=c.order_line_id WHERE c.id=$1', [balance.commitmentId]);
            if (o)
                affected.add(o.order_id);
        }
        else {
            // Free stock absorbs the loss first; allocate remaining physical backing to oldest reservations.
            const cs = await ctx.manager.query<{
                id: string;
                s: number;
                order_id: string;
            }[]>(`SELECT c.id,c.s,l.order_id FROM wms.commitments c JOIN wms.order_lines l ON l.id=c.order_line_id WHERE c.source_balance_id=$1 AND c.s>0 ORDER BY c.created_at,c.id`, [balance.id]);
            let remaining = balance.quantity - p.quantity;
            for (const c of cs) {
                const backed = Math.min(c.s, remaining);
                remaining -= backed;
                const deficit = c.s - backed;
                if (deficit) {
                    await shiftCommitment(ctx, { commitmentId: c.id, from: 'S', to: 'D', quantity: deficit });
                    affected.add(c.order_id);
                }
            }
        }
        const tasks = await ctx.manager.query<{
            id: string;
            status: string;
            remaining: number;
            type: string;
        }[]>(`SELECT id,status,type,planned-confirmed-closed_short AS remaining FROM wms.tasks WHERE source_balance_id=$1 AND status IN ('OPEN','IN_PROGRESS','EXCEPTION') ORDER BY created_at,id`, [balance.id]);
        const [reserved] = await ctx.manager.query<{
            n: string;
        }[]>('SELECT coalesce(sum(s),0)::text AS n FROM wms.commitments WHERE source_balance_id=$1', [balance.id]);
        let claimable = Math.max(0, balance.quantity - p.quantity - Number(reserved?.n ?? 0));
        let frozen = false;
        for (const task of tasks) {
            if (task.type === 'PICK')
                continue;
            if (task.remaining <= claimable) {
                claimable -= task.remaining;
                continue;
            }
            if (task.status === 'OPEN') {
                await ctx.manager.query("UPDATE wms.tasks SET status='CANCELLED',version=version+1,updated_at=$2 WHERE id=$1", [task.id, ctx.now]);
                await ctx.audit({ entityType: 'task', entityId: task.id, action: 'adjustment.invalidate', before: { status: task.status }, after: { status: 'CANCELLED', reason: p.reason } });
            }
            else {
                frozen = true;
                await freeze(ctx, balance.id, balance.locationId, 'Started work requires physical reconciliation after recorded loss.');
            }
        }
        // Pick tasks are backed by S; unsupported unstarted tasks must not remain executable after a deficit.
        for (const task of tasks.filter(t => t.type === 'PICK')) {
            const [c] = await ctx.manager.query<{
                s: number;
            }[]>('SELECT c.s FROM wms.tasks t JOIN wms.commitments c ON c.id=t.commitment_id WHERE t.id=$1', [task.id]);
            if (c && task.remaining > c.s) {
                if (task.status === 'OPEN') {
                    await ctx.manager.query("UPDATE wms.tasks SET status='CANCELLED',version=version+1,updated_at=$2 WHERE id=$1", [task.id, ctx.now]);
                    await ctx.audit({ entityType: 'task', entityId: task.id, action: 'adjustment.invalidate', after: { reason: p.reason } });
                }
                else {
                    frozen = true;
                    await freeze(ctx, balance.id, balance.locationId, 'Started picking requires reconciliation after recorded loss.');
                }
            }
        }
        if (frozen) {
            const rows = await ctx.manager.query<{
                order_id: string;
            }[]>('SELECT DISTINCT l.order_id FROM wms.commitments c JOIN wms.order_lines l ON l.id=c.order_line_id WHERE c.source_balance_id=$1 AND c.s>0', [balance.id]);
            for (const row of rows)
                affected.add(row.order_id);
        }
        for (const id of affected) {
            await markOrder(ctx, id, 'Physical loss requires backing reconciliation.');
            await ctx.audit({ entityType: 'order', entityId: id, action: 'adjustment.deficit', after: { movementId: movement.id, reason: p.reason } });
        }
        // Writing off the last custody of a cancelling order can be what completes its cancellation.
        // An order with an open exception is left untouched: unresolved departure stays blocked (D-036).
        for (const id of affected) {
            const [open] = await ctx.manager.query<unknown[]>("SELECT id FROM wms.exceptions WHERE order_id=$1 AND status='OPEN' LIMIT 1", [id]);
            if (!open)
                await finalizeCancellation(ctx, id);
        }
        await assertBackingWithinStock(ctx, balance.id);
        await ctx.audit({ entityType: 'adjustment', entityId: movement.id, action: 'adjustment.loss', before: { quantity: balance.quantity, version: balance.version }, after: { quantity: balance.quantity - p.quantity, unitCostSnapshot: cost?.unit_cost ?? null, affectedOrders: [...affected], frozen, reason: p.reason } });
        return { outcome: 'APPLIED', result: { movementId: movement.id, balanceId: balance.id, quantity: p.quantity, direction: 'LOSS', frozen } };
    } };
