import { AppError } from '../../plugins/errors.js';
import type { InventoryContext } from './ledger.js';
import { findBalanceState, type BalanceState } from './stock-state.js';

/**
 * Source claims (ARCHITECTURE §2, D-021). Tasks carry the claims; these checks keep them within
 * stock. Call under the warehouse lock, before inserting a task that takes `quantity` from a
 * source balance (an independent claim: every task type except PICK, which is backed by the
 * commitment's S).
 *
 * The check is arithmetic: S + active independent claims + quantity ≤ recorded quantity. Which
 * sources a workflow may draw from (accepted inbound for putaway, fulfilment or restricted custody
 * for recovery, ...) is the workflow's rule, not this primitive's.
 */
export async function assertSourceClaimable(
  ctx: InventoryContext,
  request: { balanceId: string; quantity: number },
): Promise<BalanceState> {
  if (!Number.isSafeInteger(request.quantity) || request.quantity < 1) {
    throw new RangeError('Claim quantity must be a positive integer.');
  }
  const balance = await findBalanceState(ctx.manager, ctx.warehouse.id, request.balanceId, ctx.businessDate);
  if (!balance) throw new AppError(404, 'NOT_FOUND', 'Balance not found.');
  const free = balance.quantity - balance.reserved - balance.claimed;
  if (request.quantity > free) {
    throw new AppError(409, 'INSUFFICIENT_STOCK', `Only ${Math.max(0, free)} units of this balance are unclaimed.`, {
      balanceId: balance.id,
      quantity: balance.quantity,
      reserved: balance.reserved,
      claimed: balance.claimed,
      requested: request.quantity,
    });
  }
  return balance;
}

/**
 * Post-condition for commands that change stock, claims or S of a balance: executable backing
 * (S + independent claims) must not exceed recorded stock unless the balance is frozen by an open
 * exception, in which case the excess is explicit, reported uncertainty (ARCHITECTURE §2). Call
 * after the movement and the task or commitment updates of the same command.
 */
export async function assertBackingWithinStock(ctx: InventoryContext, balanceId: string): Promise<void> {
  const balance = await findBalanceState(ctx.manager, ctx.warehouse.id, balanceId, ctx.businessDate);
  if (!balance) throw new AppError(404, 'NOT_FOUND', 'Balance not found.');
  if (!balance.frozen && balance.reserved + balance.claimed > balance.quantity) {
    throw new AppError(409, 'INSUFFICIENT_STOCK', 'Reservations and claims on this balance would exceed its recorded stock.', {
      balanceId,
      quantity: balance.quantity,
      reserved: balance.reserved,
      claimed: balance.claimed,
    });
  }
}
