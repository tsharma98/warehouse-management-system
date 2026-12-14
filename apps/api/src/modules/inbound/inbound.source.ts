import { AppError } from '../../plugins/errors.js';
import { findBalanceState } from '../inventory/stock-state.js';
import type { CommandContext } from '../operations/run-command.js';

/** Recheck normal inbound work under the warehouse lock, including freezes from other slices. */
export async function requireInboundSource(ctx: CommandContext, balanceId: string) {
  const source = await findBalanceState(ctx.manager, ctx.warehouse.id, balanceId, ctx.businessDate);
  if (!source) throw new AppError(404, 'NOT_FOUND', 'Source balance not found.');
  if (source.ineligibleReasons.some((reason) => reason === 'LOCATION_BLOCKED' || reason === 'LOCATION_INACTIVE')) {
    throw new AppError(409, 'LOCATION_UNAVAILABLE', 'The source location is blocked or inactive.');
  }
  if (source.frozen) {
    throw new AppError(409, 'INVALID_TRANSITION', 'The source is frozen pending physical reconciliation.', { balanceId });
  }
  if (source.reserved + source.claimed > source.quantity) {
    throw new AppError(409, 'INSUFFICIENT_STOCK', 'The source no longer supports its active claims.', { balanceId });
  }
  return source;
}
