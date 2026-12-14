import type { ConfirmTaskRequest } from '@wms/contracts';
import { AppError } from '../../plugins/errors.js';
import { assertBatchScan, assertLocationScan, assertSkuScan } from '../catalog/scan.js';
import { findBalanceState } from '../inventory/stock-state.js';
import { findBalance, moveStock, removeStock } from '../inventory/ledger.js';
import { shiftCommitment } from '../inventory/commitments.js';
import { assertPlacement } from '../inventory/placement.js';
import { assertBackingWithinStock } from '../inventory/claims.js';
import type { CommandContext } from '../operations/run-command.js';
import type { TaskConfirmHandler, TaskConfirmHandlers } from '../tasks/task.commands.js';
import { recordProgress, remainingOf, type TaskRecord } from '../tasks/task.repository.js';
import { assertRecoveryCountKnown, custody, fullCustody, invalid, locationType, packageOf, packingLocation, taskOrder, verifySnapshot, type Custody, type PackageConfirmation } from './outbound.service.js';
export async function verifyContents(ctx: CommandContext, rows: Custody[], scans: PackageConfirmation['contents'], locationScan: string) {
    if (rows.length !== scans.length || new Set(scans.map(s => s.balanceId)).size !== scans.length)
        throw invalid('Scan every current balance exactly once.');
    for (const b of rows) {
        const scan = scans.find(s => s.balanceId === b.id);
        if (!scan || scan.quantity !== b.quantity)
            throw invalid('Verified contents must exactly match current custody.');
        await assertLocationScan(ctx, b.location_id, locationScan);
        await assertSkuScan(ctx, b.sku_id, scan.skuScan);
        assertBatchScan(b.batch_code, scan.batchScan);
    }
}
export function packageScan(expected: string, actual: string) { if (actual.trim().toUpperCase() !== expected.toUpperCase())
    throw new AppError(409, 'IDENTITY_MISMATCH', 'Package scan does not match.'); }
function within(task: TaskRecord, n: number) { if (n > remainingOf(task))
    throw new AppError(409, 'QUANTITY_EXCEEDS_REMAINING', 'Quantity exceeds the remaining work.'); }
async function finish(ctx: CommandContext, task: TaskRecord, n: number, movementIds: string[]) {
    const after = await recordProgress(ctx, task, n);
    await ctx.audit({ entityType: 'task', entityId: task.id, action: 'task.confirm', before: { confirmed: task.confirmed }, after: { confirmed: after.confirmed, movementIds } });
    return { movementIds, lotId: task.lotId };
}
const pick: TaskConfirmHandler = async (ctx, task, request) => {
    if (request.type !== 'PICK')
        throw invalid('Pick confirmation required.');
    within(task, request.quantity);
    const source = await findBalanceState(ctx.manager, ctx.warehouse.id, task.sourceBalanceId!, ctx.businessDate);
    if (!source?.eligible)
        throw invalid('Pick source is no longer eligible.');
    const [c] = await ctx.manager.query<{
        id: string;
        s: number;
        source_balance_id: string;
        lot_id: string;
    }[]>('SELECT * FROM wms.commitments WHERE id=(SELECT commitment_id FROM wms.tasks WHERE id=$1)', [task.id]);
    if (!c || c.s < request.quantity || c.source_balance_id !== source.id || c.lot_id !== task.lotId)
        throw invalid('Pick backing changed.');
    const [lot] = await ctx.manager.query<{
        batch_code: string | null;
    }[]>('SELECT batch_code FROM wms.lots WHERE id=$1', [task.lotId]);
    await assertLocationScan(ctx, source.locationId, request.sourceLocationScan);
    await assertLocationScan(ctx, task.destinationLocationId!, request.destinationLocationScan);
    await assertSkuScan(ctx, task.skuId!, request.skuScan);
    assertBatchScan(lot!.batch_code, request.batchScan);
    await locationType(ctx, task.destinationLocationId!, 'PACKING');
    await assertPlacement(ctx, { locationId: task.destinationLocationId!, skuId: task.skuId!, quantity: request.quantity, mode: 'CONFIRM' });
    const result = await moveStock(ctx, { type: 'PICK', fromBalanceId: source.id, to: { locationId: task.destinationLocationId!, condition: 'ACCEPTED', commitmentId: c.id }, quantity: request.quantity, taskId: task.id });
    await shiftCommitment(ctx, { commitmentId: c.id, from: 'S', to: 'F', quantity: request.quantity });
    const effect = await finish(ctx, task, request.quantity, [result.movement.id]);
    await assertBackingWithinStock(ctx, source.id);
    return effect;
};
const pack: TaskConfirmHandler = async (ctx, task, request) => {
    if (request.type !== 'PACK')
        throw invalid('Pack confirmation required.');
    const id = (await taskOrder(ctx, task))!, rows = await fullCustody(ctx, id), pkg = await packageOf(ctx, id), dest = await packingLocation(ctx, id);
    if (['VOID', 'STAGED', 'DISPATCHED'].includes(pkg.status) || rows.some(b => b.location_id !== dest))
        throw invalid('All contents must be physically at packing.');
    await locationType(ctx, dest, 'PACKING');
    packageScan(pkg.code, request.packageScan);
    await verifyContents(ctx, rows, request.contents, request.locationScan);
    const seq = pkg.pack_seq + 1;
    const grouped = new Map<string, {
        c: string;
        lot: string;
        n: number;
    }>();
    for (const b of rows) {
        const key = `${b.commitment_id}:${b.lot_id}`, old = grouped.get(key);
        grouped.set(key, { c: b.commitment_id, lot: b.lot_id, n: (old?.n ?? 0) + b.quantity });
    }
    for (const g of grouped.values())
        await ctx.manager.query('INSERT INTO wms.package_contents(warehouse_id,package_id,pack_seq,commitment_id,lot_id,quantity,operation_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [ctx.warehouse.id, pkg.id, seq, g.c, g.lot, g.n, ctx.operationId, ctx.now]);
    await ctx.manager.query("UPDATE wms.packages SET status='PACKED',pack_seq=$2,staging_location_id=NULL,updated_at=$3 WHERE id=$1", [pkg.id, seq, ctx.now]);
    await ctx.audit({ entityType: 'package', entityId: pkg.id, action: 'package.pack', after: { packSeq: seq } });
    return finish(ctx, task, 1, []);
};
const stage: TaskConfirmHandler = async (ctx, task, request) => {
    if (request.type !== 'STAGE')
        throw invalid('Stage confirmation required.');
    within(task, request.quantity);
    const id = (await taskOrder(ctx, task))!, rows = await fullCustody(ctx, id), pkg = await verifySnapshot(ctx, id, rows);
    if (pkg.status !== 'PACKED' || pkg.staging_location_id !== task.destinationLocationId)
        throw invalid('Package staging work changed.');
    packageScan(pkg.code, request.packageScan);
    const b = rows.find(b => b.id === task.sourceBalanceId);
    if (!b)
        throw invalid('Stage source is empty.');
    await assertLocationScan(ctx, b.location_id, request.sourceLocationScan);
    await assertLocationScan(ctx, task.destinationLocationId!, request.destinationLocationScan);
    await assertSkuScan(ctx, b.sku_id, request.skuScan);
    assertBatchScan(b.batch_code, request.batchScan);
    await locationType(ctx, task.destinationLocationId!, 'STAGING');
    await assertPlacement(ctx, { locationId: task.destinationLocationId!, skuId: b.sku_id, quantity: request.quantity, mode: 'CONFIRM' });
    const moved = await moveStock(ctx, { type: 'STAGE', fromBalanceId: b.id, to: { locationId: task.destinationLocationId!, condition: 'ACCEPTED', commitmentId: b.commitment_id }, quantity: request.quantity, taskId: task.id });
    const effect = await finish(ctx, task, request.quantity, [moved.movement.id]);
    const after = await custody(ctx, id);
    if (after.every(b => b.location_id === task.destinationLocationId))
        await ctx.manager.query("UPDATE wms.packages SET status='STAGED',updated_at=$2 WHERE id=$1", [pkg.id, ctx.now]);
    return effect;
};
/** Shared deduction guard for ordinary dispatch and verified complete actual-departure reconciliation. */
export async function deductShipment(ctx: CommandContext, id: string, rows: Custody[], pkg: Awaited<ReturnType<typeof packageOf>>, taskId: string | null) {
    if (pkg.shipment_ref || pkg.status !== 'STAGED')
        throw invalid('Shipment is already dispatched or not staged.');
    for (const b of rows) {
        await removeStock(ctx, { type: 'DISPATCH', fromBalanceId: b.id, quantity: b.quantity, taskId });
        await shiftCommitment(ctx, { commitmentId: b.commitment_id, from: 'F', to: 'H', quantity: b.quantity });
    }
    const ref = `SHIP-${pkg.id.toUpperCase()}`;
    await ctx.manager.query("UPDATE wms.packages SET status='DISPATCHED',shipment_ref=$2,dispatched_at=$3,updated_at=$3 WHERE id=$1", [pkg.id, ref, ctx.now]);
    await ctx.manager.query("UPDATE wms.orders SET lifecycle='DISPATCHED',reserve_failed_reason=NULL,version=version+1,updated_at=$2 WHERE id=$1", [id, ctx.now]);
    await ctx.audit({ entityType: 'package', entityId: pkg.id, action: 'package.dispatch', after: { shipmentRef: ref } });
}
const dispatch: TaskConfirmHandler = async (ctx, task, request) => {
    if (request.type !== 'DISPATCH')
        throw invalid('Dispatch confirmation required.');
    const id = (await taskOrder(ctx, task))!, rows = await fullCustody(ctx, id), pkg = await verifySnapshot(ctx, id, rows);
    if (pkg.status !== 'STAGED' || rows.some(b => b.location_id !== pkg.staging_location_id))
        throw invalid('Complete staging is required.');
    packageScan(pkg.code, request.packageScan);
    await verifyContents(ctx, rows, request.contents, request.locationScan);
    const [busy] = await ctx.manager.query<unknown[]>("SELECT id FROM wms.tasks WHERE order_id=$1 AND id<>$2 AND status IN ('OPEN','IN_PROGRESS','EXCEPTION') LIMIT 1", [id, task.id]);
    if (busy)
        throw invalid('Other work remains active.');
    const before = await ctx.manager.query<{
        id: string;
    }[]>('SELECT id FROM wms.inventory_movements WHERE operation_id=$1', [ctx.operationId]);
    await deductShipment(ctx, id, rows, pkg, task.id);
    const movements = await ctx.manager.query<{
        id: string;
    }[]>('SELECT id FROM wms.inventory_movements WHERE operation_id=$1', [ctx.operationId]);
    return finish(ctx, task, 1, movements.filter(m => !before.some(b => b.id === m.id)).map(m => m.id));
};
const recovery: TaskConfirmHandler = async (ctx, task, request) => {
    if (request.type !== 'RECOVERY')
        throw invalid('Recovery confirmation required.');
    within(task, request.quantity);
    const id = (await taskOrder(ctx, task))!;
    const [r] = await ctx.manager.query<{
        recovery_purpose: 'CANCEL' | 'REPLACE' | 'REPACK';
        recovery_condition: 'ACCEPTED' | 'RESTRICTED' | 'DAMAGED' | 'REJECTED';
        commitment_id: string;
    }[]>('SELECT recovery_purpose,recovery_condition,commitment_id FROM wms.tasks WHERE id=$1', [task.id]);
    const b = await findBalance(ctx, task.sourceBalanceId!);
    if (!b || b.commitmentId !== r!.commitment_id)
        throw invalid('Recovery source changed.');
    await assertRecoveryCountKnown(ctx,b.id);
    const [lot] = await ctx.manager.query<{
        batch_code: string | null;
        expiry_date: string | null;
    }[]>('SELECT batch_code,expiry_date FROM wms.lots WHERE id=$1', [task.lotId]);
    await assertLocationScan(ctx, b.locationId, request.sourceLocationScan);
    await assertLocationScan(ctx, task.destinationLocationId!, request.destinationLocationScan);
    await assertSkuScan(ctx, task.skuId!, request.skuScan);
    assertBatchScan(lot!.batch_code, request.batchScan);
    if (request.expiryDate !== lot!.expiry_date || request.condition !== r!.recovery_condition)
        throw invalid('Verify condition and expiry against the directed recovery.');
    if (request.condition === 'ACCEPTED' && lot!.expiry_date !== null && lot!.expiry_date <= ctx.businessDate)
        throw invalid('Expired goods cannot return to accepted stock.');
    await assertPlacement(ctx, { locationId: task.destinationLocationId!, skuId: task.skuId!, quantity: request.quantity, mode: 'CONFIRM' });
    const moved = await moveStock(ctx, { type: 'RECOVERY', fromBalanceId: b.id, to: { locationId: task.destinationLocationId!, condition: request.condition, commitmentId: r!.recovery_purpose === 'REPACK' ? b.commitmentId : null }, quantity: request.quantity, taskId: task.id });
    if (r!.recovery_purpose !== 'REPACK')
        await shiftCommitment(ctx, { commitmentId: b.commitmentId, from: 'F', to: r!.recovery_purpose === 'CANCEL' ? 'R' : 'D', quantity: request.quantity });
    const effect = await finish(ctx, task, request.quantity, [moved.movement.id]);
    await assertBackingWithinStock(ctx, b.id);
    // The recovery module finalizes cancellation via the task confirmation command hook.
    await ctx.audit({ entityType: 'order', entityId: id, action: 'order.recover', after: { purpose: r!.recovery_purpose, quantity: request.quantity } });
    return effect;
};
export const outboundConfirmHandlers: TaskConfirmHandlers = { PICK: pick, PACK: pack, STAGE: stage, DISPATCH: dispatch, RECOVERY: recovery };
export type OutboundConfirmation = Extract<ConfirmTaskRequest, {
    type: 'PICK' | 'STAGE' | 'PACK' | 'DISPATCH' | 'RECOVERY';
}>;
