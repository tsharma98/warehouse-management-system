import { AppError } from '../../plugins/errors.js';
import type { CommandContext } from '../operations/run-command.js';
import { findLocation } from '../catalog/catalog.repository.js';
import { requireInboundSource } from '../inbound/inbound.source.js';
import { assertPlacement } from '../inventory/placement.js';
import { findBalanceState } from '../inventory/stock-state.js';
import { orderWithEligibility } from '../orders/orders.service.js';
import { assertRecoveryCountKnown, custody, fullCustody, locationType, packageOf, packingLocation, taskOrder, verifySnapshot } from '../outbound/outbound.service.js';
import { remainingOf, type TaskRecord } from '../tasks/task.repository.js';

export type EligibilityContext = Pick<CommandContext, 'manager' | 'warehouse' | 'businessDate'>;
/** Read-only provider: null means executable; a message explains why it must remain queued. */
export type ExecutableProvider = (ctx: EligibilityContext, task: TaskRecord) => Promise<string | null>;
export type ExecutableProviders = Readonly<Record<string, ExecutableProvider>>;
/** Extensions can narrow existing active-member + explicit availability eligibility per task. */
export type WorkerEligibility = (ctx: EligibilityContext, task: TaskRecord, userId: string) => Promise<boolean>;

const inbound: ExecutableProvider = async (ctx, task) => {
  if (task.type === 'RECEIPT') {
    const [line] = await ctx.manager.query<{ closed: boolean }[]>(
      'SELECT o.closed_at IS NOT NULL AS closed FROM wms.inbound_lines l JOIN wms.inbound_orders o ON o.id=l.inbound_order_id WHERE l.id=$1 AND o.warehouse_id=$2',
      [task.inboundLineId, ctx.warehouse.id]);
    return !line || line.closed ? 'The inbound expectation is closed or missing.' : null;
  }
  if (!task.sourceBalanceId) return 'The task has no source.';
  // This guard is read-only and is also used by the ordinary task start command.
  const source = await requireInboundSource(ctx as CommandContext, task.sourceBalanceId);
  if (task.type === 'PUTAWAY' && source.condition !== 'ACCEPTED') return 'Putaway source is not accepted.';
  if (task.type === 'QC' && !['PENDING_QC', 'QC_HOLD'].includes(source.condition)) return 'Source is not waiting for inspection.';
  return null;
};
const outbound: ExecutableProvider = async (ctx, task) => {
  const id = await taskOrder(ctx as CommandContext, task);
  if (!id) return 'The task has no outbound order.';
  const order = await orderWithEligibility(ctx, id);
  if (task.type === 'RECOVERY') {
    if (!['RELEASED', 'CANCELLING'].includes(order.lifecycle)) return 'Order cannot execute recovery.';
    const [uncertain] = await ctx.manager.query<unknown[]>(
      "SELECT id FROM wms.exceptions WHERE order_id=$1 AND type='ACTUAL_DEPARTURE_UNRESOLVED' AND status='OPEN'", [id]);
    if (uncertain) return 'Uncertain departure requires an owner decision.';
    if (task.sourceBalanceId) await assertRecoveryCountKnown(ctx as CommandContext, task.sourceBalanceId);
    return null;
  }
  if (order.lifecycle !== 'RELEASED' || order.holdReason || order.lines.some(l => l.deficit > 0 || l.invalidBacking > 0)) {
    return order.holdReason ?? 'Order is not released with valid backing.';
  }
  const rows = await custody(ctx, id);
  if (rows.some(b => b.condition !== 'ACCEPTED' || !b.active || b.blocked || !b.compatible || b.frozen || (b.expiry_date !== null && b.expiry_date <= ctx.businessDate))) {
    return 'Outbound custody requires reconciliation.';
  }
  const [exception] = await ctx.manager.query<unknown[]>("SELECT id FROM wms.exceptions WHERE order_id=$1 AND status='OPEN'", [id]);
  if (exception) return 'An outbound exception requires reconciliation.';
  if (task.type === 'PICK') return null;
  const complete = await fullCustody(ctx as CommandContext, id);
  const pkg = await packageOf(ctx, id);
  if (task.type === 'PACK') {
    const dest = await packingLocation(ctx, id);
    await locationType(ctx, dest, 'PACKING');
    return complete.some(b => b.location_id !== dest) || ['STAGED', 'DISPATCHED', 'VOID'].includes(pkg.status)
      ? 'Complete contents must be in packing before packing.' : null;
  }
  await verifySnapshot(ctx as CommandContext, id, complete);
  if (task.type === 'STAGE') return pkg.status === 'PACKED' ? null : 'Package must be packed before staging.';
  return pkg.status === 'STAGED' ? null : 'Package must be staged before dispatch.';
};
export const executableProviders: ExecutableProviders = {
  RECEIPT: inbound, QC: inbound, PUTAWAY: inbound,
  PICK: outbound, PACK: outbound, STAGE: outbound, DISPATCH: outbound, RECOVERY: outbound,
};

export async function executionReason(ctx: EligibilityContext, task: TaskRecord, providers: ExecutableProviders = executableProviders): Promise<string | null> {
  if (task.status !== 'OPEN' || task.assigneeUserId !== null || task.startedAt !== null || remainingOf(task) <= 0) return 'Task is already assigned, started or finished.';
  const provider = providers[task.type];
  if (!provider) return 'Automatic assignment has no executable-state provider for this task type.';
  try {
    if (task.skuId) {
      const [sku] = await ctx.manager.query<{ active: boolean }[]>('SELECT active FROM wms.skus WHERE warehouse_id=$1 AND id=$2', [ctx.warehouse.id, task.skuId]);
      if (!sku?.active) return 'Product is inactive or missing.';
    }
    const locations = [task.destinationLocationId];
    if (task.sourceBalanceId) {
      const source = await findBalanceState(ctx.manager, ctx.warehouse.id, task.sourceBalanceId, ctx.businessDate);
      if (!source || source.quantity < remainingOf(task)) return 'Source stock no longer supports the remaining work.';
      locations.push(source.locationId);
      if (task.type !== 'RECOVERY' && source.frozen) return 'Source is frozen pending reconciliation.';
      if (task.type === 'PICK' && (!source.eligible || source.reserved + source.claimed > source.quantity)) return 'Pick backing is no longer executable.';
    }
    for (const id of locations) {
      if (!id) continue;
      const location = await findLocation(ctx.manager, ctx.warehouse.id, id);
      if (!location?.active || location.blocked) return 'A task location is blocked, inactive or missing.';
    }
    if (task.destinationLocationId && task.skuId) {
      await assertPlacement(ctx, { locationId: task.destinationLocationId, skuId: task.skuId, quantity: remainingOf(task), mode: 'CONFIRM' });
    }
    return await provider(ctx, task);
  } catch (error) {
    if (error instanceof AppError && error.status >= 400 && error.status < 500) return error.message;
    throw error;
  }
}
