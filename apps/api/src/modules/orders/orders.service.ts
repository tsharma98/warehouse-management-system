import { randomUUID } from 'node:crypto';
import type { CreateOrder, EditOrder, Order } from '@wms/contracts';
import type { EntityManager } from 'typeorm';
import { AppError } from '../../plugins/errors.js';
import type { CommandContext, CommandDefinition } from '../operations/run-command.js';
import { createCommitment, shiftCommitment } from '../inventory/commitments.js';
import { findBalanceState } from '../inventory/stock-state.js';
import { assertBackingWithinStock } from '../inventory/claims.js';
import { allocatableStock, dedicatedHoldReason } from '../replenishment/replenishment.allocation.js';
import { autoPlan } from '../replenishment/replenishment.planner.js';
export async function getOrder(db: EntityManager, warehouseId: string, id: string): Promise<Order> {
    const [o] = await db.query<{
        id: string;
        code: string;
        lifecycle: Order['lifecycle'];
        demand_date: string;
        version: number;
        reserve_failed_reason: string | null;
    }[]>('SELECT * FROM wms.orders WHERE warehouse_id=$1 AND id=$2', [warehouseId, id]);
    if (!o)
        throw new AppError(404, 'NOT_FOUND', 'Order not found.');
    const lines = await db.query<{
        id: string;
        sku_id: string;
        sku_code: string;
        requested: number;
    }[]>(`SELECT l.*,s.code AS sku_code FROM wms.order_lines l JOIN wms.skus s ON s.id=l.sku_id WHERE l.order_id=$1 AND l.active ORDER BY l.position,l.id`, [id]);
    const commitments = await db.query<{
        id: string;
        order_line_id: string;
        source_balance_id: string;
        lot_id: string;
        replaces_commitment_id: string | null;
        q: number;
        s: number;
        f: number;
        d: number;
        h: number;
        r: number;
    }[]>(`SELECT c.* FROM wms.commitments c JOIN wms.order_lines l ON l.id=c.order_line_id WHERE l.order_id=$1 ORDER BY c.created_at,c.id`, [id]);
    return { id: o.id, code: o.code, lifecycle: o.lifecycle, demandDate: o.demand_date, version: o.version, holdReason: o.reserve_failed_reason,
        lines: lines.map(l => { const cs = commitments.filter(c => c.order_line_id === l.id); return { id: l.id, skuId: l.sku_id, skuCode: l.sku_code, quantity: l.requested, storage: cs.reduce((n, c) => n + c.s, 0), custody: cs.reduce((n, c) => n + c.f, 0), deficit: cs.reduce((n, c) => n + c.d, 0), dispatched: cs.reduce((n, c) => n + c.h, 0), invalidBacking: 0 }; }),
        commitments: commitments.map(c => ({ id: c.id, orderLineId: c.order_line_id, sourceBalanceId: c.source_balance_id, lotId: c.lot_id, replacesCommitmentId: c.replaces_commitment_id, q: c.q, s: c.s, f: c.f, d: c.d, h: c.h, r: c.r })) };
}
export async function orderWithEligibility(ctx: Pick<CommandContext, 'manager' | 'warehouse' | 'businessDate'>, id: string): Promise<Order> {
    const o = await getOrder(ctx.manager, ctx.warehouse.id, id);
    for (const c of o.commitments) {
        if (c.s) {
            const b = await findBalanceState(ctx.manager, ctx.warehouse.id, c.sourceBalanceId, ctx.businessDate);
            if (!b?.eligible) {
                const l = o.lines.find(l => l.id === c.orderLineId);
                if (l)
                    l.invalidBacking += c.s;
            }
        }
    }
    const invalidCustody = await ctx.manager.query<{
        order_line_id: string;
        n: string;
    }[]>(`SELECT c.order_line_id,sum(b.quantity)::text AS n FROM wms.inventory_balances b JOIN wms.commitments c ON c.id=b.commitment_id JOIN wms.order_lines l ON l.id=c.order_line_id JOIN wms.lots lt ON lt.id=b.lot_id WHERE l.order_id=$1 AND (b.condition<>'ACCEPTED' OR lt.expiry_date<=$2::date OR EXISTS(SELECT FROM wms.exceptions e WHERE e.balance_id=b.id AND e.status='OPEN')) GROUP BY c.order_line_id`, [id, ctx.businessDate]);
    for (const row of invalidCustody) {
        const line = o.lines.find(l => l.id === row.order_line_id);
        if (line)
            line.invalidBacking += Number(row.n);
    }
    return o;
}
export function checkVersion(o: Order, version: number): void { if (o.version !== version)
    throw new AppError(409, 'STALE_VERSION', 'Order changed. Reload before submitting.'); }
async function validateLines(ctx: CommandContext, lines: CreateOrder['lines']) {
    const totals = new Map<string, number>();
    for (const l of lines) {
        const total = (totals.get(l.skuId) ?? 0) + l.quantity;
        if (!Number.isSafeInteger(total) || total > 2147483647)
            throw new AppError(400, 'VALIDATION_FAILED', 'Aggregate SKU quantity exceeds the supported range.');
        totals.set(l.skuId, total);
        const [s] = await ctx.manager.query<{
            active: boolean;
        }[]>('SELECT active FROM wms.skus WHERE id=$1 AND warehouse_id=$2', [l.skuId, ctx.warehouse.id]);
        if (!s)
            throw new AppError(404, 'NOT_FOUND', 'SKU not found.');
        if (!s.active)
            throw new AppError(409, 'INVALID_TRANSITION', 'SKU is inactive.');
    }
}
async function insertLines(ctx: CommandContext, id: string, lines: CreateOrder['lines']) { for (const [position, l] of lines.entries())
    await ctx.manager.query('INSERT INTO wms.order_lines(warehouse_id,order_id,sku_id,requested,created_at,position) VALUES($1,$2,$3,$4,$5,$6)', [ctx.warehouse.id, id, l.skuId, l.quantity, ctx.now, position]); }
export const createOrderCommand: CommandDefinition<CreateOrder, Order> = { name: 'order.create', roles: ['MANAGER'], async execute(ctx, p) {
        await validateLines(ctx, p.lines);
        const [existing] = await ctx.manager.query<unknown[]>('SELECT id FROM wms.orders WHERE warehouse_id=$1 AND code=$2', [ctx.warehouse.id, p.code]);
        if (existing)
            throw new AppError(409, 'ALREADY_EXISTS', 'Order code already exists.');
        const id = randomUUID();
        await ctx.manager.query('INSERT INTO wms.orders(id,warehouse_id,code,demand_date,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$5)', [id, ctx.warehouse.id, p.code, ctx.businessDate, ctx.now]);
        await insertLines(ctx, id, p.lines);
        const result = await getOrder(ctx.manager, ctx.warehouse.id, id);
        await ctx.audit({ entityType: 'order', entityId: id, action: 'order.create', after: result });
        return { outcome: 'APPLIED', status: 201, result };
    } };
export const editOrderCommand: CommandDefinition<EditOrder, Order> = { name: 'order.edit', roles: ['MANAGER'], async execute(ctx, p) {
        const before = await getOrder(ctx.manager, ctx.warehouse.id, ctx.target);
        checkVersion(before, p.expectedVersion);
        if (before.lifecycle !== 'OPEN' || before.commitments.some(c => c.s + c.f + c.d + c.h > 0))
            throw new AppError(409, 'INVALID_TRANSITION', 'Only unallocated OPEN orders can be edited.');
        await validateLines(ctx, p.lines);
        await ctx.manager.query('UPDATE wms.order_lines SET active=false WHERE order_id=$1', [before.id]);
        await insertLines(ctx, before.id, p.lines);
        await ctx.manager.query('UPDATE wms.orders SET version=version+1,reserve_failed_reason=NULL,updated_at=$2 WHERE id=$1', [before.id, ctx.now]);
        const result = await getOrder(ctx.manager, ctx.warehouse.id, before.id);
        await ctx.audit({ entityType: 'order', entityId: before.id, action: 'order.edit', before, after: result });
        return { outcome: 'APPLIED', result };
    } };
/** Expiry converts storage backing to explicit deficit. Blocked/frozen backing stays accountable until controlled replacement. */
export async function revalidateOrder(ctx: CommandContext, id: string): Promise<Order> {
    let o = await orderWithEligibility(ctx, id);
    if (!['OPEN', 'RESERVED', 'RELEASED'].includes(o.lifecycle))
        throw new AppError(409, 'INVALID_TRANSITION', 'Order cannot be allocated in this lifecycle.');
    for (const c of o.commitments)
        if (c.s) {
            const b = await findBalanceState(ctx.manager, ctx.warehouse.id, c.sourceBalanceId, ctx.businessDate);
            if (b?.ineligibleReasons.includes('EXPIRED'))
                await shiftCommitment(ctx, { commitmentId: c.id, from: 'S', to: 'D', quantity: c.s });
        }
    o = await orderWithEligibility(ctx, id);
    return o;
}
export async function markOrder(ctx: CommandContext, id: string, hold: string | null, lifecycle?: 'RESERVED') {
    await ctx.manager.query('UPDATE wms.orders SET reserve_failed_reason=$3, lifecycle=coalesce($4,lifecycle),version=version+1,updated_at=$2 WHERE id=$1', [id, ctx.now, hold, lifecycle ?? null]);
}
export const revalidateOrderCommand: CommandDefinition<{
    expectedVersion: number;
}, Order> = { name: 'order.revalidate', roles: ['MANAGER'], async execute(ctx, p) {
        const before = await getOrder(ctx.manager, ctx.warehouse.id, ctx.target);
        checkVersion(before, p.expectedVersion);
        const o = await revalidateOrder(ctx, before.id);
        const unbacked = o.lines.some(l => l.deficit + l.invalidBacking > 0);
        const [open] = await ctx.manager.query<unknown[]>("SELECT id FROM wms.exceptions WHERE order_id=$1 AND status='OPEN' LIMIT 1", [o.id]);
        const held = unbacked || open !== undefined;
        await markOrder(ctx, o.id, unbacked ? 'Backing requires reconciliation or reallocation.' : open ? 'An open exception requires verified resolution.' : null);
        const result = await orderWithEligibility(ctx, o.id);
        await ctx.audit({ entityType: 'order', entityId: o.id, action: 'order.revalidate', before, after: result });
        return { outcome: held ? 'HELD' : 'APPLIED', result };
    } };
export function allocationCommand(replace: boolean, releasedWork?: { prepare(ctx: CommandContext, order: Order): Promise<void>; complete(ctx: CommandContext, order: Order): Promise<void> }): CommandDefinition<{
    expectedVersion: number;
}, Order> {
    return { name: replace ? 'order.reallocate' : 'order.reserve', roles: ['MANAGER'], async execute(ctx, p) {
            const before = await getOrder(ctx.manager, ctx.warehouse.id, ctx.target);
            checkVersion(before, p.expectedVersion);
            if (replace ? !['RESERVED', 'RELEASED'].includes(before.lifecycle) : before.lifecycle !== 'OPEN')
                throw new AppError(409, 'INVALID_TRANSITION', 'Order is not in the required lifecycle.');
            // Released task regeneration belongs to OUTBOUND. Do not mutate another slice's tasks.
            if (before.lifecycle === 'RELEASED' && !releasedWork)
                throw new AppError(409, 'INVALID_TRANSITION', 'Released work requires the outbound reconciliation workflow.');
            if (before.lifecycle === 'RELEASED') await releasedWork!.prepare(ctx,before);
            const o = await revalidateOrder(ctx, before.id);
            const [recovery] = await ctx.manager.query<unknown[]>(`SELECT 1 FROM wms.inventory_balances b JOIN wms.commitments c ON c.id=b.commitment_id JOIN wms.order_lines l ON l.id=c.order_line_id JOIN wms.lots lt ON lt.id=b.lot_id WHERE l.order_id=$1 AND b.quantity>0 AND (b.condition<>'ACCEPTED' OR lt.expiry_date<=$2::date OR EXISTS(SELECT FROM wms.exceptions e WHERE e.balance_id=b.id AND e.status='OPEN')) LIMIT 1`, [o.id, ctx.businessDate]);
            if (recovery) {
                await markOrder(ctx, o.id, 'Recover restricted or expired fulfilment custody before replacement.');
                const result = await orderWithEligibility(ctx, o.id);
                await ctx.audit({ entityType: 'order', entityId: o.id, action: 'order.held', after: result });
                return { outcome: 'HELD', result };
            }
            const demand: {
                lineId: string;
                skuId: string;
                quantity: number;
                oldId: string | null;
                oldS: number;
            }[] = [];
            if (!replace)
                for (const l of o.lines)
                    demand.push({ lineId: l.id, skuId: l.skuId, quantity: l.quantity, oldId: null, oldS: 0 });
            else
                for (const c of o.commitments) {
                    const line = o.lines.find(l => l.id === c.orderLineId);
                    if (!line)
                        continue;
                    let invalidS = 0;
                    if (c.s) {
                        const b = await findBalanceState(ctx.manager, ctx.warehouse.id, c.sourceBalanceId, ctx.businessDate);
                        if (!b?.eligible)
                            invalidS = c.s;
                    }
                    if (c.d + invalidS)
                        demand.push({ lineId: line.id, skuId: line.skuId, quantity: c.d + invalidS, oldId: c.id, oldS: invalidS });
                }
            const inventory = new Map<string, Awaited<ReturnType<typeof allocatableStock>>>();
            const used = new Map<string, number>();
            const plan: {
                lineId: string;
                balanceId: string;
                quantity: number;
                oldId: string | null;
            }[] = [];
            let shortage: string | null = null;
            for (const d of demand) {
                // Dedicated picking (D-053): SKUs with an enabled policy allocate only from pick faces.
                if (!inventory.has(d.skuId))
                    inventory.set(d.skuId, await allocatableStock(ctx.manager, ctx.warehouse.id, d.skuId, ctx.businessDate));
                let remaining = d.quantity;
                for (const b of inventory.get(d.skuId) ?? []) {
                    const take = Math.min(remaining, b.available - (used.get(b.id) ?? 0));
                    if (take > 0) {
                        plan.push({ lineId: d.lineId, balanceId: b.id, quantity: take, oldId: d.oldId });
                        used.set(b.id, (used.get(b.id) ?? 0) + take);
                        remaining -= take;
                    }
                    if (!remaining)
                        break;
                }
                if (remaining) {
                    const required = demand.filter(x => x.skuId === d.skuId).reduce((n, x) => n + x.quantity, 0);
                    shortage = await dedicatedHoldReason(ctx.manager, ctx.warehouse.id, d.skuId, required, ctx.businessDate)
                        ?? 'Insufficient eligible stock for the complete order allocation.';
                    break;
                }
            }
            if (shortage) {
                await markOrder(ctx, o.id, shortage);
                const result = await orderWithEligibility(ctx, o.id);
                await ctx.audit({ entityType: 'order', entityId: o.id, action: 'order.held', before, after: result });
                // Demand trigger (REP-02/REP-04): unserved pick-face demand plans replenishment at once.
                await autoPlan(ctx, demand.map(x => x.skuId), 'ORDER_HELD');
                return { outcome: 'HELD', result };
            }
            for (const d of demand)
                if (d.oldId) {
                    if (d.oldS)
                        await shiftCommitment(ctx, { commitmentId: d.oldId, from: 'S', to: 'D', quantity: d.oldS });
                    await shiftCommitment(ctx, { commitmentId: d.oldId, from: 'D', to: 'R', quantity: d.quantity });
                }
            for (const step of plan) {
                await createCommitment(ctx, { orderLineId: step.lineId, sourceBalanceId: step.balanceId, quantity: step.quantity, replacesCommitmentId: step.oldId });
                await assertBackingWithinStock(ctx, step.balanceId);
            }
            await markOrder(ctx, o.id, null, before.lifecycle === 'RELEASED' ? undefined : 'RESERVED');
            if (before.lifecycle === 'RELEASED') await releasedWork!.complete(ctx, await orderWithEligibility(ctx,o.id));
            const result = await orderWithEligibility(ctx, o.id);
            await ctx.audit({ entityType: 'order', entityId: o.id, action: replace ? 'order.reallocate' : 'order.reserve', before, after: result });
            // Min-max trigger (REP-02/REP-04): new backing lowers the free stock of a pick face.
            await autoPlan(ctx, demand.map(x => x.skuId), 'ORDER_RESERVED');
            return { outcome: 'APPLIED', result };
        } };
}
export const reserveOrderCommand = allocationCommand(false);
export const reallocateOrderCommand = allocationCommand(true);
