import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { releaseOrderSchema, outboundTaskSchema, ConfirmTaskRequest, Order } from '@wms/contracts';
import { AppError } from '../../plugins/errors.js';
import type { CommandContext, CommandDefinition } from '../operations/run-command.js';
import { checkVersion, getOrder, markOrder, orderWithEligibility, revalidateOrder } from '../orders/orders.service.js';
import { assertPlacement } from '../inventory/placement.js';
import { assertSourceClaimable } from '../inventory/claims.js';
import { findLocation } from '../catalog/catalog.repository.js';
import { requireAssignableUser, type TaskRecord } from '../tasks/task.repository.js';
import { assertQualified } from '../auto-assignment/qualifications.js';
import { createException } from '../tasks/exception.repository.js';
export const invalid = (message: string) => new AppError(409, 'INVALID_TRANSITION', message);
export const activeSql = "('OPEN','IN_PROGRESS','EXCEPTION')";
export type Ctx = {
    manager: CommandContext['manager'];
    warehouse: Pick<CommandContext['warehouse'], 'id'>;
};
export interface Custody {
    id: string;
    commitment_id: string;
    lot_id: string;
    sku_id: string;
    sku_code: string;
    batch_code: string | null;
    expiry_date: string | null;
    location_id: string;
    location_code: string;
    condition: string;
    quantity: number;
    active: boolean;
    blocked: boolean;
    compatible: boolean;
    frozen: boolean;
}
export async function custody(ctx: Ctx, id: string): Promise<Custody[]> {
    return ctx.manager.query<Custody[]>(`SELECT b.id,b.commitment_id,b.lot_id,b.condition,b.quantity,b.location_id,lt.sku_id,s.code AS sku_code,lt.batch_code,lt.expiry_date,
  loc.code AS location_code,loc.active,loc.blocked,loc.capabilities @> s.required_capabilities AS compatible,
  EXISTS(SELECT FROM wms.exceptions e WHERE e.balance_id=b.id AND e.status='OPEN') AS frozen
  FROM wms.inventory_balances b JOIN wms.commitments c ON c.id=b.commitment_id JOIN wms.order_lines l ON l.id=c.order_line_id
  JOIN wms.lots lt ON lt.id=b.lot_id JOIN wms.skus s ON s.id=lt.sku_id JOIN wms.locations loc ON loc.id=b.location_id
  WHERE l.order_id=$1 AND b.warehouse_id=$2 AND b.quantity>0 ORDER BY b.id`, [id, ctx.warehouse.id]);
}
export interface Package {
    id: string;
    code: string;
    status: 'REPACK_REQUIRED' | 'PACKED' | 'STAGED' | 'DISPATCHED' | 'VOID';
    pack_seq: number;
    staging_location_id: string | null;
    shipment_ref: string | null;
}
export async function packageOf(ctx: Pick<CommandContext, 'manager' | 'warehouse'>, id: string): Promise<Package> {
    const [p] = await ctx.manager.query<Package[]>('SELECT * FROM wms.packages WHERE order_id=$1 AND warehouse_id=$2', [id, ctx.warehouse.id]);
    if (!p)
        throw invalid('Release the order before package work.');
    return p;
}
export async function taskOrder(ctx: CommandContext, task: TaskRecord): Promise<string | null> {
    const [row] = await ctx.manager.query<{
        order_id: string | null;
    }[]>('SELECT order_id FROM wms.tasks WHERE id=$1 AND warehouse_id=$2', [task.id, ctx.warehouse.id]);
    return row?.order_id ?? null;
}
export async function packingLocation(ctx: Pick<CommandContext, 'manager' | 'warehouse'>, id: string): Promise<string> {
    const [row] = await ctx.manager.query<{
        packing_location_id: string | null;
    }[]>('SELECT packing_location_id FROM wms.orders WHERE id=$1 AND warehouse_id=$2', [id, ctx.warehouse.id]);
    if (!row?.packing_location_id)
        throw invalid('Order has no packing destination.');
    return row.packing_location_id;
}
export async function locationType(ctx: Pick<CommandContext, 'manager' | 'warehouse'>, id: string, type: string) {
    const loc = await findLocation(ctx.manager, ctx.warehouse.id, id);
    if (!loc)
        throw new AppError(404, 'NOT_FOUND', 'Location not found.');
    if (loc.type !== type || !loc.active || loc.blocked)
        throw invalid(`Choose an active unblocked ${type.toLowerCase()} location.`);
    return loc;
}
export async function newTask(ctx: CommandContext, data: {
    orderId: string;
    type: string;
    quantity: number;
    skuId?: string;
    lotId?: string;
    sourceId?: string;
    destinationId?: string;
    commitmentId?: string;
    assignee: string | null;
    purpose?: string;
    condition?: string;
}) {
    if (data.assignee)
        await requireAssignableUser(ctx, data.assignee);
    const id = randomUUID();
    await ctx.manager.query(`INSERT INTO wms.tasks(id,warehouse_id,order_id,type,planned,sku_id,lot_id,source_balance_id,destination_location_id,commitment_id,assignee_user_id,recovery_purpose,recovery_condition,created_at,updated_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14)`, [id, ctx.warehouse.id, data.orderId, data.type, data.quantity, data.skuId ?? null, data.lotId ?? null, data.sourceId ?? null, data.destinationId ?? null, data.commitmentId ?? null, data.assignee, data.purpose ?? null, data.condition ?? null, ctx.now]);
    if (data.assignee)
        await assertQualified(ctx, id, data.assignee);
    await ctx.audit({ entityType: 'task', entityId: id, action: 'outbound.task-create', after: data });
    return id;
}
export async function generatePicks(ctx: CommandContext, order: Order, assignee: string | null) {
    const destination = await packingLocation(ctx, order.id);
    await locationType(ctx, destination, 'PACKING');
    for (const c of order.commitments.filter(c => c.s > 0)) {
        const [claims] = await ctx.manager.query<{
            n: string;
        }[]>(`SELECT coalesce(sum(planned-confirmed-closed_short),0)::text AS n FROM wms.tasks WHERE commitment_id=$1 AND type='PICK' AND status IN ${activeSql}`, [c.id]);
        const quantity = c.s - Number(claims?.n ?? 0);
        if (quantity <= 0)
            continue;
        const line = order.lines.find(l => l.id === c.orderLineId)!;
        await assertPlacement(ctx, { locationId: destination, skuId: line.skuId, quantity, mode: 'NEW_CLAIM' });
        await newTask(ctx, { orderId: order.id, type: 'PICK', quantity, skuId: line.skuId, lotId: c.lotId, sourceId: c.sourceBalanceId, destinationId: destination, commitmentId: c.id, assignee });
    }
}
/** Persist lazy expiry and invalidate unsupported OPEN picks; started work stays accountable. */
export async function validateOutbound(ctx: CommandContext, id: string): Promise<Order> {
    let o = await revalidateOrder(ctx, id);
    const tasks = await ctx.manager.query<{
        id: string;
        status: string;
        remaining: number;
        s: number;
    }[]>(`SELECT t.id,t.status,t.planned-t.confirmed-t.closed_short AS remaining,c.s FROM wms.tasks t JOIN wms.commitments c ON c.id=t.commitment_id WHERE t.order_id=$1 AND t.type='PICK' AND t.status IN ${activeSql}`, [id]);
    for (const t of tasks)
        if (t.remaining > t.s && t.status === 'OPEN') {
            await ctx.manager.query("UPDATE wms.tasks SET status='CANCELLED',version=version+1,updated_at=$2 WHERE id=$1", [t.id, ctx.now]);
            await ctx.audit({ entityType: 'task', entityId: t.id, action: 'outbound.invalidate', after: { reason: 'Backing invalidated' } });
        }
    const [e] = await ctx.manager.query<{
        n: string;
    }[]>("SELECT count(*)::text AS n FROM wms.exceptions WHERE order_id=$1 AND status='OPEN'", [id]);
    const cs = await custody(ctx, id);
    const badCustody = cs.some(b => b.condition !== 'ACCEPTED' || (b.expiry_date !== null && b.expiry_date <= ctx.businessDate) || !b.active || b.blocked || !b.compatible || b.frozen);
    const held = o.lines.some(l => l.deficit + l.invalidBacking > 0) || badCustody || Number(e?.n ?? 0) > 0;
    await markOrder(ctx, id, held ? 'Backing, custody or an operational discrepancy requires reconciliation.' : null);
    o = await orderWithEligibility(ctx, id);
    await ctx.audit({ entityType: 'order', entityId: id, action: 'outbound.revalidate', after: { holdReason: o.holdReason, lifecycle: o.lifecycle } });
    return o;
}
export async function fullCustody(ctx: CommandContext, id: string) {
    const o = await orderWithEligibility(ctx, id);
    if (o.lifecycle !== 'RELEASED' || o.holdReason || o.lines.some(l => l.storage || l.deficit || l.invalidBacking || l.custody !== l.quantity))
        throw invalid('Complete eligible picked contents with no hold are required.');
    const rows = await custody(ctx, id);
    if (rows.some(b => b.condition !== 'ACCEPTED' || !b.active || b.blocked || !b.compatible || b.frozen || (b.expiry_date !== null && b.expiry_date <= ctx.businessDate)))
        throw invalid('Custody requires recovery or reconciliation.');
    return rows;
}
export async function verifySnapshot(ctx: CommandContext, id: string, rows: Custody[]) {
    const p = await packageOf(ctx, id);
    if (!['PACKED', 'STAGED'].includes(p.status))
        throw invalid('Repack the current contents before continuing.');
    const snapshot = await ctx.manager.query<{
        commitment_id: string;
        lot_id: string;
        quantity: number;
    }[]>('SELECT commitment_id,lot_id,quantity FROM wms.package_contents WHERE package_id=$1 AND pack_seq=$2', [p.id, p.pack_seq]);
    const actual = new Map<string, number>();
    for (const b of rows)
        actual.set(`${b.commitment_id}:${b.lot_id}`, (actual.get(`${b.commitment_id}:${b.lot_id}`) ?? 0) + b.quantity);
    if (actual.size !== snapshot.length || snapshot.some(s => actual.get(`${s.commitment_id}:${s.lot_id}`) !== s.quantity))
        throw invalid('Package contents changed; re-verification is required.');
    return p;
}
export const releaseOrderCommand: CommandDefinition<z.infer<typeof releaseOrderSchema>, Order> = { name: 'order.release', roles: ['MANAGER'], async execute(ctx, p) {
        const before = await getOrder(ctx.manager, ctx.warehouse.id, ctx.target);
        checkVersion(before, p.expectedVersion);
        if (before.lifecycle !== 'RESERVED')
            throw invalid('Reserve the complete order before release.');
        const o = await validateOutbound(ctx, before.id);
        if (o.holdReason)
            return { outcome: 'HELD', result: o };
        await locationType(ctx, p.packingLocationId, 'PACKING');
        await ctx.manager.query("UPDATE wms.orders SET packing_location_id=$2,lifecycle='RELEASED',updated_at=$3 WHERE id=$1", [o.id, p.packingLocationId, ctx.now]);
        const id = randomUUID();
        await ctx.manager.query('INSERT INTO wms.packages(id,warehouse_id,order_id,code,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$5)', [id, ctx.warehouse.id, o.id, `PKG-${id.toUpperCase()}`, ctx.now]);
        await generatePicks(ctx, o, p.assigneeUserId);
        await ctx.audit({ entityType: 'order', entityId: o.id, action: 'order.release', before, after: { packingLocationId: p.packingLocationId } });
        return { outcome: 'APPLIED', result: await getOrder(ctx.manager, ctx.warehouse.id, o.id) };
    } };
export const createOutboundTaskCommand: CommandDefinition<z.infer<typeof outboundTaskSchema>, {
    taskIds: string[];
}> = { name: 'outbound.create-task', roles: ['MANAGER'], async execute(ctx, p) {
        const o = await validateOutbound(ctx, ctx.target);
        if (o.holdReason)
            return { outcome: 'HELD', result: { taskIds: [] } };
        const rows = await fullCustody(ctx, o.id), pkg = await packageOf(ctx, o.id);
        const [existing] = await ctx.manager.query<unknown[]>(`SELECT id FROM wms.tasks WHERE order_id=$1 AND status IN ${activeSql} AND type IN ('PACK','STAGE','DISPATCH','RECOVERY') LIMIT 1`, [o.id]);
        if (existing)
            throw invalid('Finish or reconcile existing package/recovery work first.');
        const taskIds: string[] = [];
        if (p.type === 'PACK') {
            const dest = await packingLocation(ctx, o.id);
            await locationType(ctx, dest, 'PACKING');
            if (rows.some(b => b.location_id !== dest))
                throw invalid('Physically return all package contents to packing before packing.');
            if (['STAGED', 'DISPATCHED', 'VOID'].includes(pkg.status))
                throw invalid('Package is not ready for packing.');
            taskIds.push(await newTask(ctx, { orderId: o.id, type: 'PACK', quantity: 1, assignee: p.assigneeUserId }));
        }
        else if (p.type === 'STAGE') {
            if (pkg.status !== 'PACKED' || !p.destinationLocationId)
                throw invalid('Pack before staging; choose a staging destination.');
            await verifySnapshot(ctx, o.id, rows);
            await locationType(ctx, p.destinationLocationId, 'STAGING');
            for (const b of rows) {
                if (b.location_id === p.destinationLocationId)
                    continue;
                await assertSourceClaimable(ctx, { balanceId: b.id, quantity: b.quantity });
                await assertPlacement(ctx, { locationId: p.destinationLocationId, skuId: b.sku_id, quantity: b.quantity, mode: 'NEW_CLAIM' });
                taskIds.push(await newTask(ctx, { orderId: o.id, type: 'STAGE', quantity: b.quantity, sourceId: b.id, destinationId: p.destinationLocationId, skuId: b.sku_id, lotId: b.lot_id, commitmentId: b.commitment_id, assignee: p.assigneeUserId }));
            }
            await ctx.manager.query(`UPDATE wms.packages SET staging_location_id=$2,status=CASE WHEN $4 THEN 'STAGED' ELSE status END,updated_at=$3 WHERE id=$1`, [pkg.id, p.destinationLocationId, ctx.now, taskIds.length === 0]);
        }
        else {
            if (pkg.status !== 'STAGED')
                throw invalid('Stage the complete package before dispatch.');
            await verifySnapshot(ctx, o.id, rows);
            taskIds.push(await newTask(ctx, { orderId: o.id, type: 'DISPATCH', quantity: 1, assignee: p.assigneeUserId }));
        }
        return { outcome: 'APPLIED', status: 201, result: { taskIds } };
    } };
export async function outboundStart(ctx: CommandContext, task: TaskRecord): Promise<boolean> {
    const id = await taskOrder(ctx, task);
    if (!id)
        return true;
    const o = await getOrder(ctx.manager, ctx.warehouse.id, id);
    if (task.type === 'RECOVERY') {
        const [unresolved]=await ctx.manager.query<unknown[]>("SELECT id FROM wms.exceptions WHERE order_id=$1 AND type='ACTUAL_DEPARTURE_UNRESOLVED' AND status='OPEN' LIMIT 1",[id]);
        if(unresolved)throw invalid('Owner decision required before moving uncertain departure custody.');
        if (!['RELEASED', 'CANCELLING'].includes(o.lifecycle))
            throw invalid('Order cannot execute recovery.');
        return true;
    }
    if (o.lifecycle !== 'RELEASED')
        throw invalid('Order is not released; use reconciliation after cancellation.');
    const checked = await validateOutbound(ctx, id);
    return checked.holdReason === null;
}
export async function outboundReport(ctx: CommandContext, task: TaskRecord) {
    const id = await taskOrder(ctx, task);
    if (!id)
        return;
    await markOrder(ctx, id, 'Task discrepancy requires verified resolution.');
    // Generic task discrepancy carries the source freeze; also attach order identity for recovery views.
    await ctx.manager.query("UPDATE wms.exceptions SET order_id=$2 WHERE task_id=$1 AND type='TASK_DISCREPANCY' AND status='OPEN'", [task.id, id]);
}
export async function physicalDepartureException(ctx: CommandContext, id: string, observation: Record<string, unknown>) {
    const e = await createException(ctx, { type: 'ACTUAL_DEPARTURE_UNRESOLVED', observed: observation });
    await ctx.manager.query('UPDATE wms.exceptions SET order_id=$2 WHERE id=$1', [e, id]);
    await markOrder(ctx, id, 'Owner decision required: incomplete or identity-uncertain actual departure.');
    return e;
}
// Keep the union type visible to handlers without adding alternative physical endpoints.
export type PackageConfirmation = Extract<ConfirmTaskRequest, {
    type: 'PACK' | 'DISPATCH';
}>;
export const releasedWork = {
    async prepare(ctx: CommandContext, o: Order) {
        const [busy] = await ctx.manager.query<unknown[]>(`SELECT id FROM wms.tasks WHERE order_id=$1 AND status IN ('IN_PROGRESS','EXCEPTION') LIMIT 1`, [o.id]);
        const [exception] = await ctx.manager.query<unknown[]>("SELECT id FROM wms.exceptions WHERE order_id=$1 AND status='OPEN' LIMIT 1", [o.id]);
        if (busy || exception)
            throw invalid('Reconcile started or uncertain work before replacing backing.');
        const open = await ctx.manager.query<{
            id: string;
        }[]>("SELECT id FROM wms.tasks WHERE order_id=$1 AND status='OPEN'", [o.id]);
        for (const t of open) {
            await ctx.manager.query("UPDATE wms.tasks SET status='CANCELLED',version=version+1,updated_at=$2 WHERE id=$1", [t.id, ctx.now]);
            await ctx.audit({ entityType: 'task', entityId: t.id, action: 'outbound.invalidate', after: { reason: 'Regenerate released work after reallocation' } });
        }
    },
    async complete(ctx: CommandContext, o: Order) { await generatePicks(ctx, o, null); },
};

/** A count-loss freeze must be reconciled before directed recovery can execute that source. */
export async function assertRecoveryCountKnown(ctx:CommandContext,balanceId:string){
 const [pending]=await ctx.manager.query<unknown[]>("SELECT id FROM wms.exceptions WHERE warehouse_id=$1 AND balance_id=$2 AND type='ADJUSTMENT_RECONCILIATION' AND status='OPEN' LIMIT 1",[ctx.warehouse.id,balanceId]);
 if(pending)throw invalid('Reconcile the recorded count and unsupported claims before recovery.');
}
