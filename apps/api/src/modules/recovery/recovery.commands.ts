import type { z } from 'zod';
import type { cancelOrderSchema, acknowledgeStopSchema, recoveryTaskSchema, reconcileTaskSchema, departureSchema, Order } from '@wms/contracts';
import type { CommandContext, CommandDefinition } from '../operations/run-command.js';
import { checkVersion, getOrder, orderWithEligibility } from '../orders/orders.service.js';
import { shiftCommitment } from '../inventory/commitments.js';
import { findBalance } from '../inventory/ledger.js';
import { assertPlacement } from '../inventory/placement.js';
import { assertSourceClaimable } from '../inventory/claims.js';
import { assertBatchScan, assertLocationScan, assertSkuScan } from '../catalog/scan.js';
import { closeTaskRemainder } from '../tasks/task.commands.js';
import { requireTaskDto, requireAssignee, requireTask, type TaskRecord } from '../tasks/task.repository.js';
import { createException, resolveTaskDiscrepancies } from '../tasks/exception.repository.js';
import { activeSql, assertRecoveryCountKnown, custody, generatePicks, invalid, locationType, newTask, packageOf, packingLocation, physicalDepartureException, taskOrder, validateOutbound, verifySnapshot } from '../outbound/outbound.service.js';
import { deductShipment, packageScan, verifyContents } from '../outbound/outbound.confirm.js';
export async function releaseSafeBacking(ctx: CommandContext, id: string) {
    const o = await getOrder(ctx.manager, ctx.warehouse.id, id);
    for (const c of o.commitments) {
        const [started] = await ctx.manager.query<{
            n: string;
        }[]>(`SELECT coalesce(sum(planned-confirmed-closed_short),0)::text AS n FROM wms.tasks WHERE commitment_id=$1 AND type='PICK' AND status IN ('IN_PROGRESS','EXCEPTION')`, [c.id]);
        const safe = Math.max(0, c.s - Number(started?.n ?? 0));
        if (safe)
            await shiftCommitment(ctx, { commitmentId: c.id, from: 'S', to: 'R', quantity: safe });
        if (c.d)
            await shiftCommitment(ctx, { commitmentId: c.id, from: 'D', to: 'R', quantity: c.d });
    }
}
export async function finalizeCancellation(ctx: CommandContext, id: string) {
    const o = await getOrder(ctx.manager, ctx.warehouse.id, id);
    if (o.lifecycle !== 'CANCELLING')
        return;
    await releaseSafeBacking(ctx, id);
    const fresh = await getOrder(ctx.manager, ctx.warehouse.id, id);
    const [busy] = await ctx.manager.query<unknown[]>(`SELECT id FROM wms.tasks WHERE order_id=$1 AND status IN ${activeSql} LIMIT 1`, [id]);
    const [uncertain] = await ctx.manager.query<unknown[]>("SELECT id FROM wms.exceptions WHERE order_id=$1 AND status='OPEN' LIMIT 1", [id]);
    if (!busy && !uncertain && fresh.commitments.every(c => c.s + c.f + c.d + c.h === 0)) {
        await ctx.manager.query("UPDATE wms.orders SET lifecycle='CANCELLED',reserve_failed_reason=NULL,version=version+1,updated_at=$2 WHERE id=$1", [id, ctx.now]);
        await ctx.manager.query("UPDATE wms.packages SET status='VOID',updated_at=$2 WHERE order_id=$1", [id, ctx.now]);
        await ctx.audit({ entityType: 'order', entityId: id, action: 'order.cancelled', after: {} });
    }
}
export const cancelOrderCommand: CommandDefinition<z.infer<typeof cancelOrderSchema>, Order> = { name: 'order.cancel', roles: ['MANAGER'], reason: p => p.reason, async execute(ctx, p) {
        const o = await getOrder(ctx.manager, ctx.warehouse.id, ctx.target);
        checkVersion(o, p.expectedVersion);
        if (['DISPATCHED', 'CANCELLED', 'CANCELLING'].includes(o.lifecycle))
            throw invalid('Order cannot begin cancellation.');
        await ctx.manager.query("UPDATE wms.orders SET lifecycle='CANCELLING',cancel_requested_at=$2,reserve_failed_reason='Cancellation requires verified stop and recovery.',version=version+1,updated_at=$2 WHERE id=$1", [o.id, ctx.now]);
        const tasks = await ctx.manager.query<{
            id: string;
            status: string;
        }[]>(`SELECT id,status FROM wms.tasks WHERE order_id=$1 AND status IN ${activeSql}`, [o.id]);
        for (const t of tasks) {
            if (t.status === 'OPEN') {
                await ctx.manager.query("UPDATE wms.tasks SET status='CANCELLED',version=version+1,updated_at=$2 WHERE id=$1", [t.id, ctx.now]);
                await ctx.audit({ entityType: 'task', entityId: t.id, action: 'task.cancel', after: { reason: p.reason } });
            }
            else {
                const [existing] = await ctx.manager.query<unknown[]>("SELECT id FROM wms.exceptions WHERE task_id=$1 AND type='TASK_DISCREPANCY' AND status='OPEN'", [t.id]);
                if (!existing) {
                    const e = await createException(ctx, { type: 'TASK_DISCREPANCY', taskId: t.id, observed: { note: 'Cancellation stop acknowledgement and physical verification required.' } });
                    await ctx.manager.query('UPDATE wms.exceptions SET order_id=$2 WHERE id=$1', [e, o.id]);
                }
                await ctx.manager.query("UPDATE wms.tasks SET status='EXCEPTION',version=version+1,updated_at=$2 WHERE id=$1", [t.id, ctx.now]);
                await ctx.audit({ entityType: 'task', entityId: t.id, action: 'task.stop-request', after: { reason: p.reason } });
            }
        }
        await releaseSafeBacking(ctx, o.id);
        await finalizeCancellation(ctx, o.id);
        await ctx.audit({ entityType: 'order', entityId: o.id, action: 'order.cancel-request', before: o, after: { reason: p.reason } });
        return { outcome: 'APPLIED', result: await getOrder(ctx.manager, ctx.warehouse.id, o.id) };
    } };
export const createRecoveryCommand: CommandDefinition<z.infer<typeof recoveryTaskSchema>, {
    taskId: string;
}> = { name: 'recovery.create', roles: ['MANAGER'], reason: p => p.reason, async execute(ctx, p) {
        const o = await getOrder(ctx.manager, ctx.warehouse.id, ctx.target);
        const [unresolvedDeparture] = await ctx.manager.query<unknown[]>("SELECT id FROM wms.exceptions WHERE order_id=$1 AND type='ACTUAL_DEPARTURE_UNRESOLVED' AND status='OPEN'", [o.id]);
        if (unresolvedDeparture)
            throw invalid('Owner decision required before moving uncertain departure custody.');
        if (p.purpose === 'CANCEL' ? o.lifecycle !== 'CANCELLING' : o.lifecycle !== 'RELEASED')
            throw invalid('Recovery purpose does not match the order lifecycle.');
        const [busy] = await ctx.manager.query<unknown[]>(`SELECT id FROM wms.tasks WHERE order_id=$1 AND type<>'RECOVERY' AND status IN ${activeSql} LIMIT 1`, [o.id]);
        if (busy)
            throw invalid('Stop and reconcile all normal work before recovery.');
        const b = (await custody(ctx, o.id)).find(b => b.id === p.balanceId);
        if (!b)
            throw invalid('Recovery must use this order’s current custody.');
        await assertRecoveryCountKnown(ctx,b.id);
        if (p.purpose === 'REPACK') {
            if (b.location_id === p.destinationLocationId)
                throw invalid('This custody is already at the packing destination.');
            const dest = await packingLocation(ctx, o.id);
            if (p.destinationLocationId !== dest || p.condition !== 'ACCEPTED')
                throw invalid('Repack recovery must return eligible custody to the designated packing location.');
            await locationType(ctx, dest, 'PACKING');
            if (b.condition !== 'ACCEPTED' || (b.expiry_date !== null && b.expiry_date <= ctx.businessDate))
                throw invalid('Recover invalid goods for replacement before repacking.');
        }
        else if (p.condition === 'ACCEPTED')
            await locationType(ctx, p.destinationLocationId, 'STORAGE');
        if (p.condition === 'ACCEPTED' && b.expiry_date !== null && b.expiry_date <= ctx.businessDate)
            throw invalid('Expired goods must remain restricted.');
        await assertSourceClaimable(ctx, { balanceId: b.id, quantity: p.quantity });
        await assertPlacement(ctx, { locationId: p.destinationLocationId, skuId: b.sku_id, quantity: p.quantity, mode: 'NEW_CLAIM' });
        const taskId = await newTask(ctx, { orderId: o.id, type: 'RECOVERY', quantity: p.quantity, sourceId: b.id, destinationId: p.destinationLocationId, skuId: b.sku_id, lotId: b.lot_id, commitmentId: b.commitment_id, assignee: p.assigneeUserId, purpose: p.purpose, condition: p.condition });
        return { outcome: 'APPLIED', status: 201, result: { taskId } };
    } };
export const reconcileOutboundTaskCommand: CommandDefinition<z.infer<typeof reconcileTaskSchema>, Order> = { name: 'outbound.reconcile-task', roles: ['MANAGER'], reason: p => p.reason, async execute(ctx, p) {
        const task = await requireTask(ctx, p.taskId), id = await taskOrder(ctx, task);
        if (id !== ctx.target || task.status !== 'EXCEPTION')
            throw invalid('Select an exception task belonging to this order.');
        const o = await getOrder(ctx.manager, ctx.warehouse.id, id);
        if (o.lifecycle === 'CANCELLING') {
            const [ack] = await ctx.manager.query<unknown[]>("SELECT id FROM wms.exceptions WHERE task_id=$1 AND status='OPEN' AND observed->>'stopAcknowledgedBy'=$2", [task.id, task.assigneeUserId]);
            if (!ack)
                throw invalid('The assigned worker must acknowledge the stop before manager reconciliation.');
        }
        if (task.sourceBalanceId) {
            const b = await findBalance(ctx, task.sourceBalanceId);
            if (!b || p.observedQuantity !== b.quantity || !p.sourceLocationScan || !p.skuScan)
                throw invalid('Verify the recorded source count; reconcile any difference by adjustment first.');
            const [lt] = await ctx.manager.query<{
                batch_code: string | null;
            }[]>('SELECT batch_code FROM wms.lots WHERE id=$1', [b.lotId]);
            await assertLocationScan(ctx, b.locationId, p.sourceLocationScan);
            await assertSkuScan(ctx, task.skuId!, p.skuScan);
            assertBatchScan(lt!.batch_code, p.batchScan);
        }
        else {
            const pkg = await packageOf(ctx, id);
            if (!p.packageScan || !p.sourceLocationScan || !p.contents)
                throw invalid('Verify package identity, complete contents and actual location.');
            packageScan(pkg.code, p.packageScan);
            await verifyContents(ctx, await custody(ctx, id), p.contents, p.sourceLocationScan);
        }
        await closeTaskRemainder(ctx, task, { outcome: 'VERIFIED_NO_MOVEMENT', reason: p.reason });
        await ctx.audit({ entityType: 'task', entityId: task.id, action: 'outbound.reconcile-task', after: p });
        if (o.lifecycle === 'CANCELLING')
            await finalizeCancellation(ctx, id);
        else {
            const valid = await validateOutbound(ctx, id);
            if (!valid.holdReason)
                await generatePicks(ctx, valid, null);
        }
        return { outcome: 'APPLIED', result: await orderWithEligibility(ctx, id) };
    } };
export const actualDepartureCommand: CommandDefinition<z.infer<typeof departureSchema>, {
    exceptionId?: string;
    dispatched?: boolean;
}> = { name: 'outbound.actual-departure', roles: ['MANAGER'], reason: p => p.reason, async execute(ctx, p) {
        const o = await getOrder(ctx.manager, ctx.warehouse.id, ctx.target);
        if (o.lifecycle !== 'CANCELLING')
            throw invalid('Actual-departure reconciliation applies to cancellation uncertainty.');
        const pkg = await packageOf(ctx, o.id);
        packageScan(pkg.code, p.packageScan);
        if (!p.complete) {
            const exceptionId = await physicalDepartureException(ctx, o.id, p);
            return { outcome: 'HELD', result: { exceptionId } };
        }
        const [abnormal] = await ctx.manager.query<unknown[]>("SELECT id FROM wms.exceptions WHERE order_id=$1 AND type='ACTUAL_DEPARTURE_UNRESOLVED' AND status='OPEN'", [o.id]);
        if (abnormal)
            throw invalid('Owner decision required for the recorded abnormal departure.');
        if (o.lines.some(l => l.custody !== l.quantity || l.storage || l.deficit || l.dispatched))
            throw invalid('Only a verified complete shipment can be reconciled.');
        const rows = await custody(ctx, o.id);
        if (rows.some(b => b.condition !== 'ACCEPTED' || (b.expiry_date !== null && b.expiry_date <= ctx.businessDate) || b.location_id !== pkg.staging_location_id))
            throw invalid('Complete eligible staged custody is required.');
        await verifySnapshot(ctx, o.id, rows);
        await verifyContents(ctx, rows, p.contents, p.locationScan);
        const tasks = await ctx.manager.query<{
            id: string;
            type: string;
        }[]>(`SELECT id,type FROM wms.tasks WHERE order_id=$1 AND status IN ${activeSql}`, [o.id]);
        if (tasks.some(t => t.type !== 'DISPATCH'))
            throw invalid('Resolve other uncertain work before actual departure reconciliation.');
        await deductShipment(ctx, o.id, rows, pkg, null);
        for (const t of tasks) {
            const task = await requireTask(ctx, t.id);
            await closeTaskRemainder(ctx, task, { outcome: 'ACTUAL_COMPLETE_DEPARTURE', reason: p.reason });
            await resolveTaskDiscrepancies(ctx, t.id, { reason: p.reason });
        }
        await ctx.audit({ entityType: 'order', entityId: o.id, action: 'order.cancellation-unsuccessful', after: p });
        return { outcome: 'APPLIED', result: { dispatched: true } };
    } };
export async function afterOutboundConfirmation(ctx: CommandContext, task: TaskRecord) { const id = await taskOrder(ctx, task); if (id)
    await finalizeCancellation(ctx, id); }
export const acknowledgeStopCommand: CommandDefinition<z.infer<typeof acknowledgeStopSchema>, unknown> = { name: 'task.acknowledge-stop', roles: ['MANAGER', 'WORKER'], reason: p => p.note, async execute(ctx, p) {
        const task = await requireTask(ctx, ctx.target);
        requireAssignee(ctx, task);
        const id = await taskOrder(ctx, task);
        if (!id || task.status !== 'EXCEPTION')
            throw invalid('This task has no cancellation stop to acknowledge.');
        const o = await getOrder(ctx.manager, ctx.warehouse.id, id);
        if (o.lifecycle !== 'CANCELLING')
            throw invalid('Only cancellation stops use acknowledgement.');
        await ctx.manager.query("UPDATE wms.exceptions SET observed=coalesce(observed,'{}'::jsonb)||$2::jsonb,version=version+1,updated_at=$3 WHERE task_id=$1 AND type='TASK_DISCREPANCY' AND status='OPEN'", [task.id, JSON.stringify({ stopAcknowledgedBy: ctx.actor.userId, stopAcknowledgedAt: ctx.now.toISOString(), noUnrecordedMovement: true, note: p.note }), ctx.now]);
        await ctx.audit({ entityType: 'task', entityId: task.id, action: 'task.acknowledge-stop', after: p });
        return { outcome: 'APPLIED', result: await requireTaskDto(ctx.manager, ctx.warehouse.id, task.id) };
    } };
